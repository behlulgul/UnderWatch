import struct

vpk_dir_path = r'Z:\SteamLibrary\steamapps\common\Underlords\game\dac\pak01_dir.vpk'
target_file = 'gamestate_integration_sample'

with open(vpk_dir_path, 'rb') as f:
    sig = struct.unpack('I', f.read(4))[0]
    ver = struct.unpack('I', f.read(4))[0]
    tree_size = struct.unpack('I', f.read(4))[0]
    
    # VPK v2 has extra header fields
    file_data_section_size = struct.unpack('I', f.read(4))[0]
    archive_md5_section_size = struct.unpack('I', f.read(4))[0]
    other_md5_section_size = struct.unpack('I', f.read(4))[0]
    signature_section_size = struct.unpack('I', f.read(4))[0]
    
    header_size = 28  # 7 * 4 bytes for v2
    tree_start = f.tell()
    
    # Parse tree: extensions -> paths -> filenames
    while True:
        ext = b''
        while True:
            c = f.read(1)
            if c == b'\x00':
                break
            ext += c
        if ext == b'':
            break
        
        while True:
            path = b''
            while True:
                c = f.read(1)
                if c == b'\x00':
                    break
                path += c
            if path == b'':
                break
            
            while True:
                filename = b''
                while True:
                    c = f.read(1)
                    if c == b'\x00':
                        break
                    filename += c
                if filename == b'':
                    break
                
                # Read entry data
                crc = struct.unpack('I', f.read(4))[0]
                preload_bytes = struct.unpack('H', f.read(2))[0]
                archive_index = struct.unpack('H', f.read(2))[0]
                entry_offset = struct.unpack('I', f.read(4))[0]
                entry_length = struct.unpack('I', f.read(4))[0]
                terminator = struct.unpack('H', f.read(2))[0]
                
                preload_data = f.read(preload_bytes) if preload_bytes > 0 else b''
                
                full_path = f"{path.decode()}/{filename.decode()}.{ext.decode()}"
                
                if target_file in full_path.lower():
                    print(f"Found: {full_path}")
                    print(f"  Archive: {archive_index}, Offset: {entry_offset}, Length: {entry_length}, Preload: {preload_bytes}")
                    
                    if archive_index == 0x7fff:
                        # Data is in the dir file itself, after the tree
                        data_offset = header_size + tree_size + entry_offset
                        current_pos = f.tell()
                        f.seek(data_offset)
                        data = f.read(entry_length)
                        f.seek(current_pos)
                        print(f"\n--- FILE CONTENTS ---")
                        print(preload_data.decode('utf-8', errors='replace') + data.decode('utf-8', errors='replace'))
                    else:
                        # Data is in archive file pak01_XXX.vpk
                        archive_path = vpk_dir_path.replace('_dir.vpk', f'_{archive_index:03d}.vpk')
                        current_pos = f.tell()
                        with open(archive_path, 'rb') as af:
                            af.seek(entry_offset)
                            data = af.read(entry_length)
                        f.seek(current_pos)
                        print(f"\n--- FILE CONTENTS ---")
                        print(preload_data.decode('utf-8', errors='replace') + data.decode('utf-8', errors='replace'))
