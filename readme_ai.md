# UnderWatch: AI Advisor ve Build Advisor

Bu belge mevcut kodun çalışma mantığını özetler ve ilerideki geliştirmeler için bir başlangıç noktasıdır. Buradaki **mevcut davranış** ile **iyileştirme önerileri** birbirinden ayrıdır.

## 1. Kısa özet

- **AI Advisor**, bütün danışman sekmelerini kapsayan ekranın adıdır.
- **Team Optimizer**, mevcut oyunda kullanılabilecek takımları arar; seçili build varsa hedef kadroyu ona bağlar.
- **Build Advisor**, kayıtlı build'leri mevcut sahiplik, havuz, rakipler ve eşyalarla karşılaştırıp sıralar.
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

### Snapshot güvenilirliği (ilk sprint)

[advisorContext.ts](frontend/src/features/ai-advisor/engine/advisorContext.ts), mevcut modelleri kullanarak tek canlı maç bağlamını üretir. Team Optimizer artık ayrıca Redux veya havuz hesabı okumaz; aynı engine girdilerini kullanır.

- Redux her kabul edilen paket için yerel `snapshotRevision` tutar. `snapshotId`, maç kimliği ve bu revision'dan oluşur.
- Public sequence her oyuncu için, private/shop sequence ayrı karşılaştırılır. Bunlar tek global GSI sayacı değildir. Eski sequence korunmuş güncel veriyi geriye götüremez; aynı sequence tekrar gönderilince kaynak zamanı yenilenmez.
- Daha eski transport paketleri reddedilir. Yeni maçta oyuncu sequence'leri sıfırdan başlayabilir.
- Veri yaşı, backend'in Socket.IO gönderim zamanından değil public ve private kaynak `timestamp` alanlarından hesaplanır. Offset içermeyen zamanlar backend ve tarayıcının aynı yerel saat diliminde olduğunu varsayar.
- **90 saniye**, bir oyun kuralı değil muhafazakâr bir uygulama güvenlik sınırıdır. İki saniyelik kontrolle board/shop yaşı bu sınırı aşarsa veya bağlantı, temel ekonomi, sequence, shop, seçili build ya da hero verisi eksikse canlı ekonomi `WAIT FOR FRESH DATA` verir. Shop/satış/Now eylemleri, 3★ yatırımları ve canlı roll planı gizlenir.
- Eksik/bayat rakipler ve havuz tahminleri ayrıca uyarılır; veri varmış gibi kesin sonuç iddia edilmez. Kendi verisi geçerliyse rakip eksikliği tek başına bütün kararları kapatmaz.
- Oyun/mod sürümü GSI'dan doğrulanmış değildir. Eylül 2020 Standard hedefi, doğrulanmış oyun sürümüymüş gibi sunulmaz.

Analiz kimliği: maç, snapshot, seçili build, oyun verisi içerik parmak izi ve yapılandırma parmak izi. Yapılandırma; stratejik/eşya ağırlıklarını, build içeriğini, analiz kaynağını, optimizer pin/stat tercihlerini ve Sync sayacını kapsar. Worker mesajları bu kimliği taşır; eski kimlik veya iş numarası olan mesajlar uygulanmaz. Sadece aynı arama girdileri kaldığında önceki takım yeni snapshot üzerinde yeniden oluşturulur; her pakette yeni worker araması başlatılmaz. Maç/veri sürümü değişirse eski arama tohumu bırakılır.

`Analysis data` bölümünde kaynak yaşı, sequence'ler, sürümler, seçili build, analiz kaynağı ve uyarılar görülebilir. Ekonomi/3★/roll sonuçları metadata zarfıyla, worker ve build sıralaması sonuçları kendi metadata alanıyla ilişkilidir. Güven seviyesi sayısal kazanma olasılığı değildir; geçerli analiz de sezgisel olduğu için `limited` kalır.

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
- Web Worker içinde **simulated annealing** ile kahraman değişimleri denenir.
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

[economyAdvice.ts](frontend/src/features/ai-advisor/utils/economyAdvice.ts) bir ekonomik optimizasyon simülasyonu değil, sıralı bir karar ağacıdır:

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

### 3★ yatırım öncelikleri

[threeStarAdvice.ts](frontend/src/features/ai-advisor/utils/threeStarAdvice.ts):

- P1: odak; P2: duruma bağlı; P3: 3★ kovalamama.
- Kopya sayısı, maliyet, havuz, can / altın ve tahmini carry / tank rolü kullanılır.
- Düşük maliyetli kahramanlarda ilerleme daha erken değerlendirilir; 3 maliyet için genelde 7, pahalı açık hedefler için 8 kopyaya yaklaşılması gerekir.
- Aynı anda en fazla bir kahraman P1 olur.
- Build seçiliyse sadece sahip olunan build kahramanları listelenir; kayıtlı hedefi 3★ olmayan kahraman için 3★ kovalamaca önerilmez.

Buradaki carry tespiti temel saldırı DPS'ine, tank tespiti temel dayanıklılığa dayanır; bütün yetenek gücünü kapsamaz.

### Optimal Roll Level ve level planı

- Seçili build için yalnızca eksik hedefler, mevcut levelden 10'a kadar karşılaştırılır.
- Roll Score, hedeflerin shop'ta görünme ihtimallerinin toplamıdır; **tek bir olasılık değildir ve 1'i aşabilir**.
- En iyi shop skoru, o levele hemen çıkılması gerektiği anlamına gelmez.
- `buyAtLevel`, `upgradeAtLevel`, `rollPriority` ve `levelingStrategy` kaydedilmişse gösterilir; yoksa tier / shop tablosundan rehber üretilir.
- Build adına göre Knights, Mages gibi türler için verilen level ipuçları doğrulanmış meta verisi değil, isim tabanlı rehberdir.

### Tahta, eşya ve Underlord

- **Target Build:** kayıtlı build konumlarını korur. BOARD / BENCH mevcut sahipliği ve yıldızları; NEED eksik kahramanı ve kayıtlı hedef yıldızını gösterir. Canlı tahtanın bütün koordinatlarını bu görünüme kopyalamaz.
- **Owned team formation:** sadece mevcut tahtadaki kahramanlar, Barricade, Target Dummy ve görünen Underlord için öneri üretir; bench'i otomatik sahaya eklemez.
- Konumlandırma roller ve rakip tehditleriyle çalışır; normal ve aynalanmış dizilimlerden hareket tasarrufu sağlayanı seçebilir.
- Geçersiz / çakışan konumlar veya eksik Underlord bilgisi öneriyi sınırlayabilir.
- Eşya ataması uyum puanlarını sıralayan açgözlü bir eşleştirmedir; küresel optimum garantisi yoktur. Aynı kahramanın farklı kopyaları için ayrıntılı eşya ataması sınırlıdır.

### Sync ne yapıyor?

Kayıtlı build'leri sunucudan yeniden yükler ve optimizer aramalarını soğuk başlangıçla başlatır.
Seçimi, pin'leri ve istatistik tercihlerini silmez. Eski worker sonuçları iş kimliğiyle elenir.
**Oyundan yeni GSI paketi istemez**; en son alınmış canlı veriyle çalışır.

## 5. Build Advisor nasıl sıralıyor?

Ana hesap [builds.ts](frontend/src/features/ai-advisor/engine/builds.ts) içindeki `evaluateBuild` ve `rankBuilds` fonksiyonlarıdır.
Yeni build üretmez; kaydedilmiş, boş olmayan build'leri değerlendirir.

### A. Stratejik kalite: 0–100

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

**Önemli:** Ekrandaki fit / “owned %”, sadece gerçekten sahip olunan kahraman yüzdesi değildir; havuz erişilebilirliğini de içerir.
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

## 6. Bilinen sınırlar ve iyileştirme öncelikleri

İlk sprintte sağ panel iki değerlendirmeyi ayırır:

- **Your current situation:** seçili build'den bağımsız, sahip olunan mevcut takımın ekonomi değerlendirmesi.
- **Build plan:** aynı canlı durumla seçili build'in kopya/yıldız hedeflerini izleyen alternatif plan.

Aksiyon türleri farklıysa bu fark açıkça raporlanır; iki tavsiye art arda uygulanacak emirler değildir. `Input consistency`, optimizer/ekonomi/3★ sonuçlarının aynı snapshot, build ve sürümlere bağlı olup olmadığını gösterir; owned aramasında shop'un bilinçli olarak dışlandığını açıklar. Build Advisor'ın canlı geçiş adımları da veri güvenilir değilken gizlenir; stratejik puan katsayıları değişmez. Coach prompt, snapshot kimliğini ve güvenilirlik uyarılarını içerir.

Henüz tek nihai aksiyon seçen bir Decision Engine yoktur. Aynı aksiyon türünün farklı kahramanları hedeflemesi, modüller arası bütün çelişkiler ve expected value karşılaştırması otomatik çözülmez. Bunlar sonraki sprintte yapılandırılmış aksiyon modeliyle ele alınmalıdır.

Aşağıdakiler kalan geliştirme önerileridir:

| Öncelik | Konu | Önerilen iyileştirme |
| --- | --- | --- |
| P0 | Veri güncelliği | İlk koruma mevcut; farklı saat dilimleri ve gerçek GSI yayın sıklığıyla güvenlik sınırını doğrulama |
| P0 | Ortak karar bağlamı | Ortak kimlik mevcut; optimizer dışındaki her uzman çıktısını da ayrı yapılandırılmış sonuç zarfına taşıma |
| P0 | Çelişen tavsiyeler | Build geçiş planı ile ekonomi kararını ortak eylem modeline bağlama |
| P1 | Build doğruluğu | Kadro, alliance eşikleri, yıldız hedefleri ve kullanılan oyun sürümünü kaynaklarla doğrulama |
| P1 | Ekonomi modeli | Faiz kaybı, beklenen hasar, sonraki tur geliri, XP zamanlaması ve beklenen yükseltme maliyetini hesaba katma |
| P1 | Güç tahmini | Yetenekler, eşyalar, gerçek yıldız istatistikleri ve Underlord katkısını ortak takım değerlendirmesine katma |
| P1 | Havuz doğruluğu | Elenen oyuncular, eksik rakip verisi, shop geri dönüş kuralları ve bağımsız slot varsayımını oyun mekanikleriyle doğrulama |
| P1 | Kopya / slot ayrıntısı | Aynı kahramanın farklı kopyalarını ve bench kapasitesini eylem bazında modelleme |
| P2 | Eşya ataması | Açgözlü eşleştirmeyi kapasite kısıtlı optimal atama ile karşılaştırma |
| P2 | Açıklanabilirlik | Her kararda build ID, veri yaşı, değişen girdi ve en güçlü iki nedeni gösterebilme |
| P2 | Ölçüm | Kayıtlı maç snapshot'larını tekrar oynatarak tavsiye kararlılığı ve sonuç ilişkisini ölçme |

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

**Sonraki adım:** Mevcut snapshot koruması üstünde yapılandırılmış aksiyon modeli kurmak; farklı amaçları tek harcama önceliğinde uzlaştırmak. İlk sprint scoring ağırlıklarını değiştirmez ve sonraki phase'leri tamamlanmış saymaz.
