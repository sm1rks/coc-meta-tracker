import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { getTargetIconSize } from '../src/utils/iconUtils.ts';

// Disable sharp cache to prevent file locking/EBUSY on Windows
sharp.cache(false);

const iconsDir = path.join(process.cwd(), 'public', 'icons');
const forceRecompress = process.argv.includes('--recompress');

async function run() {
  if (!fs.existsSync(iconsDir)) {
    console.error(`Directory not found: ${iconsDir}`);
    process.exit(1);
  }

  const placeholderPath = path.join(iconsDir, 'placeholder.webp');
  const placeholderBuf = fs.existsSync(placeholderPath) ? fs.readFileSync(placeholderPath) : null;

  const files = fs.readdirSync(iconsDir);
  console.log(`Scanning ${files.length} files in ${iconsDir}...`);

  let totalOriginalSize = 0;
  let totalNewSize = 0;
  let processedCount = 0;

  for (const file of files) {
    const filePath = path.join(iconsDir, file);
    const ext = file.toLowerCase();
    const targetSize = getTargetIconSize(file);

    if (ext.endsWith('.png')) {
      const webpFilename = file.substring(0, file.length - 4) + '.webp';
      const webpPath = path.join(iconsDir, webpFilename);
      const webpTargetSize = getTargetIconSize(webpFilename);

      try {
        const origStats = fs.statSync(filePath);
        totalOriginalSize += origStats.size;

        await sharp(filePath)
          .resize(webpTargetSize, webpTargetSize, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80, effort: 6 })
          .toFile(webpPath);

        const newStats = fs.statSync(webpPath);
        totalNewSize += newStats.size;
        processedCount++;

        console.log(`Converted & Resized: ${file} -> ${webpFilename} (${(origStats.size / 1024).toFixed(1)} KB -> ${(newStats.size / 1024).toFixed(1)} KB, -${(((origStats.size - newStats.size) / origStats.size) * 100).toFixed(1)}%)`);

        fs.unlinkSync(filePath);
      } catch (err) {
        console.error(`Failed to convert ${file}:`, err);
      }
    } else if (ext.endsWith('.webp')) {
      try {
        const origStats = fs.statSync(filePath);
        // Keep placeholder.webp and its copies byte-identical so sync-equipment can detect and replace them later
        if (
          file === 'placeholder.webp' ||
          (placeholderBuf && origStats.size === placeholderBuf.length && fs.readFileSync(filePath).equals(placeholderBuf))
        ) {
          continue;
        }
        const metadata = await sharp(filePath).metadata();
        const needsResize =
          (metadata.width && metadata.width > targetSize) ||
          (metadata.height && metadata.height > targetSize);

        if (needsResize || forceRecompress) {
          totalOriginalSize += origStats.size;
          const tempPath = filePath + '.tmp';

          await sharp(filePath)
            .resize(targetSize, targetSize, { fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 80, effort: 6 })
            .toFile(tempPath);

          const newStats = fs.statSync(tempPath);
          if (newStats.size < origStats.size || needsResize) {
            fs.unlinkSync(filePath);
            fs.renameSync(tempPath, filePath);
            totalNewSize += newStats.size;
            processedCount++;
            console.log(`Resized: ${file} (${metadata.width}x${metadata.height} -> <=${targetSize}px) (${(origStats.size / 1024).toFixed(1)} KB -> ${(newStats.size / 1024).toFixed(1)} KB, -${(((origStats.size - newStats.size) / origStats.size) * 100).toFixed(1)}%)`);
          } else {
            fs.unlinkSync(tempPath);
            totalOriginalSize -= origStats.size;
          }
        }
      } catch (err) {
        console.error(`Failed to resize ${file}:`, err);
      }
    }
  }

  if (processedCount > 0) {
    const totalSavings = totalOriginalSize - totalNewSize;
    const totalSavingsPct = ((totalSavings / totalOriginalSize) * 100).toFixed(1);
    console.log(`\nImage optimization completed!`);
    console.log(`Optimized ${processedCount} images.`);
    console.log(`Total original size of optimized files: ${(totalOriginalSize / (1024 * 1024)).toFixed(2)} MB`);
    console.log(`Total optimized size: ${(totalNewSize / (1024 * 1024)).toFixed(2)} MB`);
    console.log(`Total size savings: ${(totalSavings / (1024 * 1024)).toFixed(2)} MB (-${totalSavingsPct}%)`);
  } else {
    console.log('\nNo images needed optimization.');
  }
}

run().catch(err => {
  console.error('Fatal error during optimization:', err);
  process.exit(1);
});
