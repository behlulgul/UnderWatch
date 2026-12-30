# UnderWatch: AI Advisor ve Build Advisor

Bu belge mevcut kodun çalışma mantığını özetler ve ilerideki geliştirmeler için bir başlangıç noktasıdır. Buradaki **mevcut davranış** ile **iyileştirme önerileri** birbirinden ayrıdır.

## 1. Kısa özet

- **AI Advisor**, bütün danışman sekmelerini kapsayan ekranın adıdır.
- **Team Optimizer**, mevcut oyunda kullanılabilecek takımları arar; seçili build varsa hedef kadroyu ona bağlar.
- **Build Advisor**, kayıtlı build'leri karşılaştırır; **Live discovery** ile canlı duruma uygun yeni, doğrulanmamış kompozisyon adayları da üretir.
- Üstteki **Recommended action** kartı, tek harcama önceliğini, maliyeti, can/altın/XP/seri durumunu, sonrasında yapılacak kontrolü ve oyundaki sırayla shop'u gösterir (alınacak kart vurgulu). Mevcut tahta ve seçili build ayrı değerlendirilir; gerekçeleri sağ paneldeki kapalı detaylarda kalır.
- Sistem kendi kendine öğrenen bir model veya savaş simülatörü değildir. Kurallar, oyun verileri ve yaklaşık puanlamalar kullanır.
- **Copy coach prompt**, motor sonuçlarını harici bir dil modeline sorabilmek için panoya metin kopyalar. Bu işlem otomatik bir model çağrısı yapmaz.
- Puanlar kazanma olasılığı değildir. Farklı panellerdeki puanlar da aynı ölçeği veya amacı temsil etmez.

## 2. Veriler nereden geliyor?

```text
Dota Underlords GSI
  -> backend: oyun verisini işleme ve bellekte güncel durumu tutma
  -> Socket.IO: match_update
  -> Redux: matchSlice
  -> useAdvisorEngine: ortak analiz bağlamı
  -> analiz fonksiyonları ve Team Optimizer worker'ları
  -> AI Advisor panelleri
```

Başlıca girdiler:

| Girdi | Kullanımı |
| --- | --- |
| Kendi tahtan ve bench'in | Sahiplik, yıldızlar, yükseltme kopyaları, yerleşim |
| Can, altın, level, XP, seri | Roll / level / biriktirme kararları |
| Shop ve reroll ücreti | Hemen alınabilecek hedefler, ücretsiz roll, harcama kontrolü |
| Görünen rakipler | Havuz tüketimi, tehditler, karşı hamleler, göreli güç |
| Kahraman verisi | İstatistikler, alliance'lar, roller ve yetenek ipuçları |
| Eşya ve yetenek verisi | Eşya uyumu, etkin yetenekler, Underlord değerlendirmesi |
| Kayıtlı build'ler | Hedef kahramanlar, yıldızlar, core / flexible, konum ve level rehberi |

Oynanan karakter, public ve private verilerdeki `player_slot` eşleştirilerek bulunur.
Sahiplik tahta ve bench'i kapsar; mevcut formasyon ise yalnızca tahtadaki birimlerle hesaplanır.

### Snapshot güvenilirliği

[advisorContext.ts](frontend/src/features/ai-advisor/engine/advisorContext.ts), mevcut modelleri kullanarak tek canlı maç bağlamını üretir. Team Optimizer artık ayrıca Redux veya havuz hesabı okumaz; aynı engine girdilerini kullanır.

- Redux her kabul edilen paket için yerel `snapshotRevision` tutar. `snapshotId`, maç kimliği ve bu revision'dan oluşur.
- Public sequence her oyuncu için, private/shop sequence ayrı karşılaştırılır. Bunlar tek global GSI sayacı değildir. Eski sequence korunmuş güncel veriyi geriye götüremez; aynı sequence tekrar gönderilince kaynak zamanı yenilenmez.
- Daha eski transport paketleri reddedilir. Yeni maçta oyuncu sequence'leri sıfırdan başlayabilir.
- Veri yaşı, backend'in Socket.IO gönderim zamanından değil public ve private kaynak `timestamp` alanlarından hesaplanır. Offset içermeyen zamanlar backend ve tarayıcının aynı yerel saat diliminde olduğunu varsayar.
- **90 saniye**, bir oyun kuralı değil muhafazakâr bir uygulama güvenlik sınırıdır. İki saniyelik kontrolle board/shop yaşı bu sınırı aşarsa veya bağlantı, temel ekonomi, sequence, shop, seçili build ya da hero verisi eksikse canlı ekonomi `WAIT FOR FRESH DATA` verir. Shop/satış/Now eylemleri, 3★ yatırımları ve canlı roll planı gizlenir.
- Eksik/bayat rakipler ve havuz tahminleri ayrıca uyarılır; veri varmış gibi kesin sonuç iddia edilmez. Kendi verisi geçerliyse rakip eksikliği tek başına bütün kararları kapatmaz.
- Oyun/mod sürümü GSI'dan doğrulanmış değildir. Eylül 2020 Standard hedefi, doğrulanmış oyun sürümüymüş gibi sunulmaz.

Analiz kimliği: maç, snapshot, seçili build, oyun verisi içerik parmak izi ve yapılandırma parmak izi. Yapılandırma; stratejik/eşya ağırlıklarını, build içeriğini, analiz kaynağını, optimizer pin/stat tercihlerini ve Sync sayacını kapsar. Worker mesajları bu kimliği taşır; eski kimlik veya iş numarası olan mesajlar uygulanmaz. Sadece aynı arama girdileri kaldığında önceki takım yeni snapshot üzerinde yeniden oluşturulur; her pakette yeni worker araması başlatılmaz. Maç/veri sürümü değişirse eski arama tohumu bırakılır.

`Analysis data` bölümünde kaynak yaşı, sequence'ler, sürümler, seçili build, analiz kaynağı ve uyarılar görülebilir. Ekonomi ve 3★ çıktıları ortak `DecisionPlan.metadata` taşır; roll, worker ve build sıralaması da aynı analiz kimliğine bağlıdır. Güven seviyesi sayısal kazanma olasılığı değildir; geçerli analiz de sezgisel olduğu için `limited` kalır.

### Kahraman profili

[profiles.ts](frontend/src/features/ai-advisor/engine/profiles.ts), oyun verisindeki `hintWords`, `keywords` ve istatistiklerden profil çıkarır:

- Ön / arka hat, tank, healer, CC, alan hasarı, summon ve benzeri etiketler.
- Her yıldız için temel saldırı DPS'i ve sağlık.
- Zırha göre yaklaşık fiziksel dayanıklılık.

Örneğin `DPS = ortalama saldırı hasarı / saldırı aralığı`.
Etiketlerin veriye dayanması, bütün yetenek etkileşimlerinin veya gerçek savaş sonucunun modellendiği anlamına gelmez.

### Ortak kahraman havuzu

[poolCalculator.ts](frontend/src/utils/poolCalculator.ts):

- 1★ birimi 1, 2★ birimi 3, 3★ birimi 9 kopya sayar.
- Tier başına kahraman havuzu büyüklükleri: **30 / 20 / 18 / 12 / 10**.
- Görünen oyuncuların tükettiği kopyaları çıkarır.
- Bir kahramanın beş slotlu shop'ta en az bir kez görünme ihtimalini yaklaşık hesaplar:

```text
p_slot = tier_shop_oranı × kalan_kahraman / o_tierdeki_toplam_kalan
p_shop = 1 - (1 - p_slot)^5
```

Slotlar bağımsız kabul edilir. Sonraki roll tahminlerinde mevcut shop kopyaları ilgili yardımcı üzerinden havuzdan çıkarılır; bu, oyunun yeniden çekiliş davranışıyla ayrıca doğrulanması gereken bir model varsayımıdır.

## 3. AI Advisor içindeki iki ayrı puanlama yaklaşımı

Bu ayrım geliştirme yaparken önemlidir:

| Yaklaşım | Temel amaç | Ana dosya |
| --- | --- | --- |
| Takım arama puanı | İstatistik, alliance ve yıldız gücüyle takım karşılaştırma | [advisorCalculator.ts](frontend/src/features/ai-advisor/utils/advisorCalculator.ts) |
| Stratejik 0–100 puanı | Uyum, counter, eşya, dayanıklılık ve oyun evresi | [scoring.ts](frontend/src/features/ai-advisor/engine/scoring.ts) |

Team Optimizer arama fonksiyonu, Build Advisor'ın bütün stratejik ağırlıklarını kullanmaz.
Örneğin rakip karşılığı ve eşya uyumu Build Advisor'da puana doğrudan girerken takım aramasında aynı şekilde hesaba katılmaz.

## 4. Team Optimizer nasıl çalışıyor?

### Takım hesapları

[useTeamExplorer.ts](frontend/src/features/ai-advisor/utils/useTeamExplorer.ts) üç hesap yürütür:

1. **Şimdiki takım:** sahip olunan kahramanlar + mevcut shop adayları.
2. **Yalnızca sahip olunan takım:** shop adayları ve seçili build yönlendirmesi hariç, mevcut kahramanlardan bağımsız arama.
3. **Son oyun takımı:** otomatik modda havuzdaki adaylardan hedef takım; build seçiliyse seçili build'in kadrosu.

Build seçildiğinde son oyun kadrosu rastgele başka bir kompozisyonla değiştirilmez.
Şimdiki takım ise mevcut imkânlar içinden seçildiği için hedef build'den farklı geçici kahramanlar içerebilir.

### Arama ve skor

- Önce açgözlü bir başlangıç takımı oluşturulur.
- Web Worker içinde **simulated annealing** ile kahraman değişimleri denenir. Rastgelelik arama girdilerinden tohumlanır; aynı girdiler soğuk başlangıçta aynı takımı verir.
- Bazı kötü ara hamleler kabul edilerek yerel optimumdan çıkılmaya çalışılır.
- Arama soğuma / yakınsama koşullarında veya en fazla 60.000 iterasyonda durur.
- Bu yöntem küresel optimum garantisi vermez.

Basitleştirilmiş arama skoru:

```text
kahraman_gücü = normalize_istatistik_puanı
               + 0.3 × kahramanın_marjinal_alliance_katkısı
takım_puanı = toplam(kahraman_gücü × yıldız_çarpanı)
             + seçili_build_odak_bonusu
```

Mevcut takımda yıldız çarpanı yaklaşık **1 / 3 / 9**'dur.
Otomatik son oyun hesabında havuz, shop oranı ve tahmini roll bütçesi üzerinden beklenen yükseltme gücü kullanılır.
Bunlar gerçek savaş hasarının kesin çarpanları değildir.

Hero pin'leri mevcut takım aramasında korunur. Build hedefleri ve flexible kahramanlar ayrıca bonus alır.
Build değişince eski takımın sıcak başlangıcı bırakılır; normal canlı veri güncellemelerinde önceki iyi sonuç tekrar kullanılabilir.

### Roll mu, level mı?

[economyAdvice.ts](frontend/src/features/ai-advisor/utils/economyAdvice.ts) uzman ekonomi politikasını üretir. Son kararı [decisionEngine.ts](frontend/src/features/ai-advisor/engine/decisionEngine.ts) verir; bunlar savaş veya ekonomik gelecek simülasyonu değildir.

Uzman politikasının sırası:

1. Can, altın, level ve tahta verisi geçersizse bekler.
2. Shop'ta alınabilir hedef varsa önce satın almayı önerir; maliyet ve bench doluluğunu denetler.
3. Yükseltmeye bir kopya kalan hedefleri ve mevcut levelde bulunabilirliklerini belirler.
4. Boş tahta slotuna bench'ten birim koyulabiliyorsa bunu XP harcamasından önce önerir.
5. İşe yarayan ücretsiz roll varsa kullanmayı önerir.
6. Yakın yükseltme ve baskı varsa roll; kullanılabilir ek slot veya daha iyi shop oranı varsa level değerlendirir.
7. Kalan durumda altın biriktirmeyi önerir.

Önemli mevcut eşikler:

- Rakiplerin medyan tahmini gücünün %80'inden düşük tahta, geride kabul edilir.
- 30 ve altı can acildir; 50–60 aralığında seri ve rakiplere göre durum da etkiler.
- Korunan yaklaşık rezerv: acilde 0g, baskı altında 10g, diğer durumda 20g.
- Level maliyeti: eksik XP'nin 5'lik paketlere yuvarlanmasıyla tahmin edilir.
- Sonraki levelde hedef bulunma puanının %15'ten fazla artması anlamlı iyileşme sayılır.

Build seçiliyse satın alma / roll hedefleri doğrudan onun kahramanlarından gelir.
Level 7 dahil, kaydedilmiş 1★ hedefler için geçici 2★ yatırımı da kabul edilir; daha sonra kayıtlı hedef esas alınır.
Havuz ve shop hesapları hangi hedefin bulunabileceğini değerlendirir; gerçek kazanma ihtimalini hesaplamaz.

#### Tek ana aksiyon nasıl seçiliyor?

- Seçili build, normal koşullarda yatırım yönünü belirler. Düşük can, kayıp serisi ve görünür rakip baskısı acil durum oluşturuyorsa mevcut tahtanın güçlendirilmesi öne alınabilir.
- Boş slota birim yerleştirme ve shop'ta doğrulanmış anlık birleşme, geleceğe dönük yatırımdan önce değerlendirilir.
- Dolu bench'te yalnızca korunmayan, fiyatı bilinen bir yedek satışı önerilebilir. Sahadaki birim için `SELL` üretilmez. Hedef zaten tamamlanmışsa yer açmak için satış yapılmaz.
- Ücretli roll, hem gösterilen hedefi satın alacak altını hem rezervi bırakmalıdır. Bench doluyken olası birleşme veya güvenli satış yoksa roll durdurulur.
- Ana kart: aksiyon, kahraman/hedef, maliyet, risk, kısa neden ve bir sonraki kontrol. Alternatif ve 2–3 aşamalı koşullu plan kapalı detaylardadır.
- `comparison`, mümkün olan satın alma, roll, kullanılabilir ek slot için level ve biriktirme seçeneklerini taşır. Her seçenek her snapshot'ta mümkün değildir.
- Aynı aksiyon türünün farklı kahramanları veya level hedeflerini göstermesi de çelişki kabul edilir. Girdi kimlikleri ayrıca kontrol edilir.
- Eski shop/tahta arama kartları ikincil seçeneklerdir; ana öneriye ek harcama emirleri değildir.

`expectedBaseGain`, `tier × 2.2^(yıldız−1)` gücü üzerinden sınırlı bir karşılaştırmadır; gerçek hasar, altın başına savaş getirisi veya kazanma olasılığı değildir. Roll için bir kopya isabet ihtimaliyle ağırlıklandırılır; yetenekler, boşalan slotu doldurma ve ortak savaş etkileşimleri simüle edilmez.

İki round altın senaryosu yalnızca bildirilen `gold_earned_this_round` iki kez tekrar ederse elde kalacak altını gösterir. Gelecek faiz, seri geliri, hasar ve ek alışverişler bilinmediği için hesaplanmış gibi gösterilmez.

### 3★ yatırım öncelikleri

[threeStarAdvice.ts](frontend/src/features/ai-advisor/utils/threeStarAdvice.ts):

- P1: odak; P2: duruma bağlı; P3: 3★ kovalamama.
- Kopya sayısı, maliyet, havuz, can / altın ve tahmini carry / tank rolü kullanılır.
- Düşük maliyetli kahramanlarda ilerleme daha erken değerlendirilir; 3 maliyet için genelde 7, pahalı açık hedefler için 8 kopyaya yaklaşılması gerekir.
- Aynı anda en fazla bir kahraman P1 olur.
- Build seçiliyse sadece sahip olunan build kahramanları listelenir; kayıtlı hedefi 3★ olmayan kahraman için 3★ kovalamaca önerilmez.

Carry tespiti temel saldırı DPS'ine, tank tespiti temel dayanıklılığa dayanır. Veri varsa stun, heal ve summon yetenekleri yardımcı rol olarak dikkate alınır; bütün yetenek gücü hesaplanmaz. Detaylarda eksik satın alma altını, yaklaşık roll altını, level maliyeti ve temel güç farkı bulunur.

### Optimal Roll Level ve level planı

- Seçili build için yalnızca eksik hedefler, mevcut levelden 10'a kadar karşılaştırılır.
- Roll Score, hedeflerin shop'ta görünme ihtimallerinin toplamıdır; **tek bir olasılık değildir ve 1'i aşabilir**.
- En iyi shop skoru, o levele hemen çıkılması gerektiği anlamına gelmez.
- `buyAtLevel`, `upgradeAtLevel`, `rollPriority` ve `levelingStrategy` kaydedilmişse gösterilir; yoksa tier / shop tablosundan rehber üretilir.
- Build adına göre Knights, Mages gibi türler için verilen level ipuçları doğrulanmış meta verisi değil, isim tabanlı rehberdir.

### Tahta, eşya ve Underlord

- **Target Build:** kayıtlı build konumlarını korur. BOARD / BENCH mevcut sahipliği ve yıldızları; NEED eksik kahramanı ve kayıtlı hedef yıldızını gösterir. Canlı tahtanın bütün koordinatlarını bu görünüme kopyalamaz.
- **Team Optimizer → Items · choose & equip:** Target Build altında açıkça görünür. Canlı tekliften en yüksek marjinal eşya-atama kazancını sağlayan ekipmanı ve mevcut tahtadaki taşıyıcısını gösterir. Bir seçim öneriliyorsa alttaki dağılım, o seçimden **sonraki** atamadır; eski dağılımla çelişmez. Seçili build'in gelecekteki eşya/taşıyıcı hedefleri ayrı gösterilir, canlı teklif veya sahip olunan eşya gibi sunulmaz. Bayat/eksik canlı veri ve bilinmeyen eşya kimlikleri canlı öneriyi durdurur. Barricade gibi eşyalar kahramana verilmez; tahta seçeneği olarak belirtilir ve ekipmanla aynı puanda karşılaştırıldığı iddia edilmez.
- **Owned team formation:** sadece mevcut tahtadaki kahramanlar, Barricade, Target Dummy ve görünen Underlord için öneri üretir; bench'i otomatik sahaya eklemez.
- Konumlandırma roller ve seçilen rakibin tehditleriyle çalışır. Position Optimizer'da **Normal / Mirrored / Auto** seçilebilir. Auto hareket maliyetini azaltır; rakip kare mesafelerini ve saldırı yollarını simüle ederek savaş optimumu bulmaz.
- Geçersiz / çakışan konumlar veya eksik Underlord bilgisi öneriyi sınırlayabilir.
- Eşya ataması [assignment.ts](frontend/src/features/ai-advisor/engine/assignment.ts) içindeki Hungarian algoritmasını kullanır: verilen taşıyıcı slotları için toplam **toplanabilir uyum puanını** en yükseğe çıkarır. Bir slota en fazla bir eşya atanır, yasak eşleşmeler kullanılmaz, artan eşyalar boşta bırakılabilir. Eşyaların birlikte savaş etkileşimlerinin optimumu değildir; aynı kahramanın fiziksel kopyalarını ayırt eden sunum hâlâ sınırlıdır.

### Sync ne yapıyor?

Kayıtlı build'leri sunucudan yeniden yükler ve optimizer aramalarını soğuk başlangıçla başlatır.
Seçimi, pin'leri ve istatistik tercihlerini silmez. Eski worker sonuçları iş kimliğiyle elenir.
**Oyundan yeni GSI paketi istemez**; en son alınmış canlı veriyle çalışır.

## 5. Build Advisor nasıl sıralıyor?

Ana hesap [builds.ts](frontend/src/features/ai-advisor/engine/builds.ts) içindeki `evaluateBuild` ve `rankBuilds` fonksiyonlarıdır. Ekrandaki sıralama seçilen metriğe göre yapılır; eşitlikte kompozisyon kalitesi kullanılır. Varsayılan metrik Current fit'tir.

| Ayrı metrik | Anlam |
| --- | --- |
| Build quality | Yalnız kompozisyonun synergy, alliance ve dayanıklılık değeri; sahiplik, rakip ve ekonomiden bağımsız |
| Current fit | Core ağırlıklı en yüksek yıldız ilerlemesi; havuz katkısı içermez, birebir kopya yüzdesi değildir |
| Accessibility | Eksik hedeflerin görünür havuz payı; mevcut shop'ta görünen hedef erişilebilir sayılır; tamamlama ihtimali değildir |
| Matchup | Görünür rakip tehditlerine sezgisel karşılık; rakip yoksa UNKNOWN |
| Execution | Mevcut altının minimum eksik satın alma maliyetine oranı; roll/XP/gelecek gelir hariç kısmi gösterge |

Eksik veri UNKNOWN, sınırlı veri partial olarak belirtilir. Bayat canlı sahiplik/ekonomi skorları kesin bilgi olarak sunulmaz. Aşağıdaki eski birleşik skorlar iç hesaplarda geriye uyumluluk için korunur; ekranda gerçek “owned %” gibi gösterilmez.

### A. İç stratejik skor: 0–100

Varsayılan ortak ağırlıklar:

| Bileşen | Ağırlık | Yaklaşım |
| --- | ---: | --- |
| Hero synergy | 25 | Kahramanların birbirleriyle rol / özellik uyumu |
| Alliance | 20 | Aktif alliance seviyelerinin toplamından yaklaşık değer |
| Counter | 20 | Görünen rakiplere karşı özellik tabanlı karşılık |
| Item | 15 | Sahip olunan her eşyanın build içindeki en iyi taşıyıcı uyumu |
| Survivability | 10 | Tank, ön hat ve healer varlığı |
| Phase | 10 | Oyuncu leveli, kahraman tier'ları, build zorluğu ve tier etiketi |

Ağırlıklar kullanıcı tarafından değiştirilebilir; negatif değerler puanlamada sıfıra kırpılır ve toplam normalize edilir.
Rakip veya eşya verisi yoksa ilgili bileşenler genellikle nötr 0.5 ile başlar; bu gerçek güven düzeyi değildir.

Build item puanı her eşyaya bağımsız en iyi taşıyıcıyı seçer. Aynı kahramanın bütün bu eşyaları aynı anda taşıyabilmesini garanti etmez.

### B. Mevcut duruma uyum: fit

Her kahraman için sahip olunan en yüksek yıldız alınır; core kahraman iki kat ağırlıklıdır.

```text
sahiplik_katkısı = min(1, 0.6 + 0.4 × mevcut_yıldız / hedef_yıldız)
sahiplik_oranı = ağırlıklı_katkı_toplamı / toplam_ağırlık
fit = 0.75 × sahiplik_oranı
      + 0.25 × eksik_kahramanların_ortalama_havuz_oranı
```

Sahip olunmayan kahramanın sahiplik katkısı sıfırdır.
Eksik kahraman yoksa havuz bileşeni 1 kabul edilir; havuz bilgisi olmayan eksik kahramanda 0.5 kullanılır.

**Önemli:** Bu eski fit formülü yalnızca sahipliği ölçmez; havuz erişilebilirliğini de içerir. Yeni Current fit metriği bundan ayrıdır.
En yüksek yıldızı kullandığı için 2★ yanında birikmiş ilave kopyaları fit formülü tam olarak değerlendirmez.

### C. Son puan

```text
canlı sahiplik bilgisi varsa:
  puan = round(0.55 × fit × 100 + 0.45 × stratejik_puan)
aksi durumda:
  puan = stratejik_puan
```

Mevcut kodda bu karar `owned.size > 0` ile verilir; yalnızca maçın açık olmasına bakılmaz.

- Fit >= 0.70: tamamlamaya yakın.
- Fit >= 0.35: ulaşılabilir.
- Daha düşük fit: uzun geçiş.
- Fit yok: başlanmamış / canlı sahiplik değerlendirilmemiş.

S / A / B etiketi tek başına sıralamayı belirlemez; stratejik puanın oyun evresi bileşenine katkı yapar.
Tanımlanamayan kahramanlar değerlendirmeden çıkarılır.

### D. Kullanıcıya üretilen plan

Build Advisor ayrıca şunları gösterir:

1. Korunacak mevcut kahramanlar.
2. Shop'ta bulunan eksik hedefler.
3. Önce aranacak core kahramanlar.
4. Sonradan eklenecekler ve core yıldız yükseltmeleri.
5. Build dışında kalıp zamanla çıkarılabilecek kahramanlar.
6. Eksik pahalı tier'lar için shop oranına dayalı level ipucu.
7. Eşya taşıyıcıları, güçlü / zayıf yönler ve rakip uyarıları.

Bu geçiş planının level önerisi, Team Optimizer'ın can / altın / XP kontrollü ekonomi kararıyla aynı algoritma değildir.
Bu yüzden “build'e erişmek için level gerekebilir” ile “şimdi level bas” birbirinden ayrılmalıdır.

### E. Underlord ve formasyon

[underlords.ts](frontend/src/features/ai-advisor/engine/underlords.ts), build'in kendi kadro ve konumları üzerinden:

- Kompozisyona uygun en iyi Underlord'u,
- İki alternatifi,
- Farklıysa mevcut rakiplere karşı durumsal seçimi,
- Konum ve alternatif konum nedenlerini üretir.

Devre dışı yetenekler hesaba katılmaz.
İçe aktarılmış Underlord notları doğrulanmış gerçek olarak kabul edilmez; motor değerlendirmesinden ayrı gösterilir.
Build Advisor'ın gösterdiği motor Underlord'u ile Target Build'de kaydedilmiş Underlord farklı olabilir.

Build Advisor'da bir karta tıklamak, Team Optimizer'ın `Target build` seçimini otomatik değiştirmez; bunlar ayrı seçim durumlarıdır.
**Use this plan in Team Optimizer** açıkça hedef seçer. Üretilmiş plan önce sunucuya kaydedilip tekrar okunur; sunucu metadata'yı korumuyorsa başarı gösterilmez, backend'in güncel kodla yeniden başlatılması istenir.

### F. Canlı keşif, acquisition ve geçiş

[buildPlanning.ts](frontend/src/features/ai-advisor/engine/buildPlanning.ts):

- Sahiplik, shop, görünen havuz, eşyalar, rakipler ve alliance tohumlarından sınırlı/deterministik greedy arama yapar; en fazla üç farklı aday gösterir. Tüm olası takımları taramaz, doğrulanmış tarihsel meta keşfi iddia etmez.
- Sadece elde, shop'ta veya görünür havuzda bulunan kahramanlar kullanılır. En güçlü sahip olunan yıldız korunur. Can/altın/havuz uygunsa yakın düşük maliyetli bir core için tek 3★ yatırım hedefi oluşturulabilir.
- Acquisition tablosu core/öncelik, eldeki ve eksik kopya, arama/yükseltme leveli, shop, havuz ve minimum satın alma maliyetini ayırır.
- Roll altını, mevcut shop teklifleri düşüldükten sonra her eksik kopyada havuz azaltılarak `güncel_roll_ücreti / p_shop` toplanmasıdır. Shop başına tek hedef kopya yaklaşımıdır; bedava gelecek shop'ları ve rakip alışverişlerini modellemez. Güncel roll ücretsizse sonraki ücret doğrulanmadığından uzun arama maliyeti UNKNOWN kalır.
- Geçiş, hazır replacement olmadan sahayı bozmaz; aktif alliance'ları korumayı, geçici kahramanları ve minimum alışveriş altınını gösterir. Tablo toplamı bütün yıldız hedeflerini aynı anda kovalamak için bütçe emri değildir.
- Lv1–4 erken oyun kartı, sahip olunan güçlü takım tahminini, geçici alliance'ı, yakın yükseltmeleri ve birkaç uzun vadeli yönü gösterir.

Build metadata: `gameMode`, `gameVersion`, `source`, `sourceDate`, `verified`, `lastValidated`. Bilinen farklı mod/dönem canlı sıralamadan çıkarılır; seçiliyse harcama kapatılır. Sürümü belirsiz kayıtlar doğrulanmış sayılmaz. JSON import'u kendi `verified: true` beyanıyla sertifikalı hale gelemez.

## 6. Rakip, bench ve yerel karar geçmişi

- [enemy.ts](frontend/src/features/ai-advisor/engine/enemy.ts), yıldız/tier gücü ve karşılık eksikliğiyle tahmini tehlike sıralar; görünür core'ları, eşya isimlerini, ortak toplanan kopyaları ve en az iki kahraman kesişen olası build'i gösterir. Eksik/bayat/gelecek zaman damgasında tehlike UNKNOWN'dur; isim eşleşmesi kesin rakip build tespiti değildir.
- [benchManager.ts](frontend/src/features/ai-advisor/engine/benchManager.ts), keep/upgrade/temporary/sell ayrımı yapar. Pin'ler, seçili hedef kopyaları, yatırım adayları ve bir kopya eksik yükseltmeler korunur. Ardışık satış adaylarında daha önce serbest bırakılmış kopyalar hesaba katılır. Satış geliri yalnız bildirilen `gold_value` varsa kullanılır.
- [matchAnalytics.ts](frontend/src/features/ai-advisor/engine/matchAnalytics.ts), **History & Replay** ekranını besler. Kayıt her ziyarette kullanıcı tarafından açılır; Team Optimizer açıkken son 80 anlamlı snapshot tarayıcıda saklanır. Hesap kimliği ve oyuncu isimleri çıkarılır; otomatik üçüncü taraf gönderimi yoktur.
- Her kayıtta snapshot, rakipler, kaynak zamanları, build, pin'ler, ağırlıklar, owned-team girdileri ve ana karar bulunur. Aynı anlamlı girdi/karar tekrarları yazılmaz. Dosya/JSON bozulması veya kota hatası görünür hata verir, kayıt durur ve önceki depolama korunur.
- Replay aynı saf karar motorunu kullanır; bugünün tahtası ve saati yerine kaydedilmiş girdileri/tazelik durumunu alır. Motor veya oyun verisi sürümü farklıysa **not-comparable** gösterilir.
- Tek snapshot veya bütün sınırlı geçmiş tekrar oynatılabilir. Aynı girdilerde farklı tavsiye grupları, build değişimi, gözlenen level/altın/can/kopya/yıldız farkları ve bildirilen bitiş dereceleri incelenebilir. Shop değişimi otomatik olarak oyuncunun ücretli roll yaptığının kanıtı sayılmaz.
- Gerçek maç sonuçlarıyla otomatik öğrenme/kalibrasyon yapılmaz. Kaydedilen tavsiyeler ve bitiş derecesi bir nedensellik veya doğruluk etiketi değildir.

### Doğrulama veya gerçek maç verisi gerektiren sınırlar

| Öncelik | Konu | Önerilen iyileştirme |
| --- | --- | --- |
| P0 | Veri güncelliği | Farklı saat dilimleri ve gerçek GSI yayın sıklığıyla güvenlik sınırını doğrulama |
| P1 | Build doğruluğu | Kadro, alliance eşikleri, yıldız hedefleri ve kullanılan oyun sürümünü kaynaklarla doğrulama |
| P1 | Ekonomi modeli | Doğrulanmış faiz/seri/hasar mekaniğiyle şu an UNKNOWN kalan değerleri doldurma |
| P1 | Güç tahmini | Yetenekler, eşyalar, gerçek yıldız istatistikleri ve Underlord katkısını ortak takım değerlendirmesine katma |
| P1 | Havuz doğruluğu | Elenen oyuncular, eksik rakip verisi, shop geri dönüş kuralları ve bağımsız slot varsayımını oyun mekanikleriyle doğrulama |
| P1 | Kopya / slot ayrıntısı | Aynı kahramanın farklı kopyalarını ve bench kapasitesini eylem bazında modelleme |
| P2 | Kalibrasyon | Yeterli ve temsil edici gerçek maç kaydıyla ağırlıkları değerlendirme; sonuç ilişkisini nedensellik saymama |

Özellikle dikkat edilmesi gereken iki varsayım:

- Düşük can, mevcut ekonomi ağacında her durumda roll sonucuna gitmez. Yakın yükseltme / somut level faydası görülmezse biriktirme sonucu kalabilir.
- `buyAtLevel` / `upgradeAtLevel` gibi rehber alanları ekranda gösterilir; bütün harcama kararlarının zorunlu kısıtı değildir.

## 7. Geliştirmeye nereden başlanmalı?

| Değişiklik | Başlangıç noktası |
| --- | --- |
| Veri bağlamı ve build yenileme | [useAdvisorEngine.ts](frontend/src/features/ai-advisor/engine/useAdvisorEngine.ts) |
| Sekmeler, seçim, Sync ve panel bağlantıları | [AiAdvisorPage.tsx](frontend/src/features/ai-advisor/AiAdvisorPage.tsx) |
| Takım araması / worker yaşam döngüsü | [useTeamExplorer.ts](frontend/src/features/ai-advisor/utils/useTeamExplorer.ts), [teamExplorer.worker.ts](frontend/src/features/ai-advisor/utils/teamExplorer.worker.ts) |
| Takım arama puanı | [advisorCalculator.ts](frontend/src/features/ai-advisor/utils/advisorCalculator.ts) |
| Build sıralaması ve geçiş adımları | [builds.ts](frontend/src/features/ai-advisor/engine/builds.ts) |
| Tek ana karar, bütçe, alternatifler ve koşullu round planı | [decisionEngine.ts](frontend/src/features/ai-advisor/engine/decisionEngine.ts) |
| Canlı build keşfi, acquisition, geçiş ve erken oyun | [buildPlanning.ts](frontend/src/features/ai-advisor/engine/buildPlanning.ts) |
| Güvenli bench yönetimi | [benchManager.ts](frontend/src/features/ai-advisor/engine/benchManager.ts) |
| Geçmiş, replay ve gözlenen sonuçlar | [matchAnalytics.ts](frontend/src/features/ai-advisor/engine/matchAnalytics.ts), [AdvisorAnalytics.tsx](frontend/src/features/ai-advisor/components/AdvisorAnalytics.tsx) |
| Ortak stratejik skor ve kahraman değeri | [scoring.ts](frontend/src/features/ai-advisor/engine/scoring.ts), [strategy.ts](frontend/src/features/ai-advisor/engine/strategy.ts) |
| Roll / level ve 3★ | [economyAdvice.ts](frontend/src/features/ai-advisor/utils/economyAdvice.ts), [threeStarAdvice.ts](frontend/src/features/ai-advisor/utils/threeStarAdvice.ts) |
| Hedef kopyalar, satın alma / satma | [buildDecisions.ts](frontend/src/features/ai-advisor/utils/buildDecisions.ts), [transitionAdvice.ts](frontend/src/features/ai-advisor/utils/transitionAdvice.ts) |
| Level planı ve seçili build roll skoru | [buildLevelPlan.ts](frontend/src/features/ai-advisor/utils/buildLevelPlan.ts) |
| Yerleşim ve Underlord | [positioning.ts](frontend/src/features/ai-advisor/engine/positioning.ts), [underlords.ts](frontend/src/features/ai-advisor/engine/underlords.ts) |
| Eşya önerileri | [itemAdvisor.ts](frontend/src/features/ai-advisor/engine/itemAdvisor.ts) |

### Doğrulama yaklaşımı

Mevcut [frontend testleri](frontend/tests) ekonomi, yıldız öncelikleri, build kararları, level planları ve formasyonlar için odaklı örnekler içerir.
Frontend derleme / tip kontrolü:

```powershell
npm --prefix frontend run build
```

Mevcut testler esbuild ile Node için paketlenip `node --test` ile çalıştırılır; paket içinde henüz bir `test` script'i yoktur.

İleride yeni davranış eklerken en değerli senaryolar:

- Aynı oyun verisinde build A'dan B'ye geçiş: eski hedef veya worker sonucu kalmamalı.
- Canlı yıldız / sahiplik değişimi: hedef formasyon ve satın alma ihtiyacı birlikte güncellenmeli.
- Verisi eksik veya bayat oyuncu / shop: kesin tavsiye yerine belirsizlik gösterilmeli.
- Shop'ta hazır yükseltme, dolu bench, sıfır altın ve ücretsiz roll.
- Kapanmış havuz, paylaşılmış carry ve tamamlanmış yıldız hedefi.
- Benzer puanlı seçeneklerde gereksiz karar değişimi / titreşim.

Yeni strateji testleri [advisorStrategy.test.tsx](frontend/tests/advisorStrategy.test.tsx) içinde acquisition/depletion, optimal eşya ataması, keşif, metrik ayrımı, güvenli satış, tek karar, bütçe koruması ve replay'i kapsar. Mevcut stratejik ağırlıklar korunmuştur; tarihsel kaynak doğrulaması ve gerçek maç kalibrasyonu yapılmış gibi gösterilmez.
