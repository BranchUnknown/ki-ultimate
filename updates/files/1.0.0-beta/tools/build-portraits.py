"""Convert supplied portraits in place, retaining source images and unchanged WebPs."""
from pathlib import Path
from PIL import Image, ImageOps

root = Path(__file__).resolve().parents[1] / 'img' / 'Portraits'
converted = 0
source_bytes = output_bytes = 0
for source in sorted(root.rglob('*')):
    if source.suffix.lower() not in ('.png', '.jpg', '.jpeg'):
        continue
    target = source.with_suffix('.webp')
    if not target.exists() or source.stat().st_mtime > target.stat().st_mtime:
        with Image.open(source) as original:
            image = ImageOps.exif_transpose(original)
            image = image.convert('RGBA' if 'A' in image.getbands() or 'transparency' in image.info else 'RGB')
            image.save(target, 'WEBP', quality=95, method=6)
        converted += 1
    with Image.open(source) as original, Image.open(target) as result:
        expected = ImageOps.exif_transpose(original)
        assert result.size == expected.size, f'Size mismatch: {source.name}'
        result.load()
    source_bytes += source.stat().st_size
    output_bytes += target.stat().st_size
    print(f'{target.relative_to(root)}: {result.size[0]}x{result.size[1]} / {target.stat().st_size:,} bytes')
print(f'Converted {converted} portraits; sources {source_bytes:,} bytes -> WebP {output_bytes:,} bytes ({(1-output_bytes/source_bytes)*100:.1f}% smaller)')
