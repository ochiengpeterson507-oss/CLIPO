import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { STORAGE_ROOT, ensureStorageDirectories } from '../server/config';
import { checkFfmpegInstallation } from '../server/services/ffmpeg';
import { isGeminiConfigured } from '../server/services/gemini';
import { checkYtdlpInstallation } from '../server/services/youtube';

async function main() {
  const cwd = process.cwd();
  const envFileExists = fs.existsSync(path.join(cwd, '.env'));
  const nodeMajor = Number(process.versions.node.split('.')[0]);

  console.log('');
  console.log('Cutline Local Environment Check');
  console.log('===============================');
  console.log(`OS / Arch       : ${process.platform} (${process.arch})`);
  console.log(`Node.js         : v${process.versions.node} ${nodeMajor >= 20 ? '[OK]' : '[UPGRADE RECOMMENDED: Node 20+]'}`);
  console.log(`Project Folder  : ${cwd}`);
  console.log(`Config (.env)   : ${envFileExists ? 'Found [OK]' : 'Not found (copy .env.example to .env)'}`);

  let storageWritable = false;
  try {
    ensureStorageDirectories();
    const probeFile = path.join(STORAGE_ROOT, '.write_probe');
    fs.writeFileSync(probeFile, 'ok', 'utf8');
    fs.unlinkSync(probeFile);
    storageWritable = true;
  } catch {
    storageWritable = false;
  }
  console.log(
    `Local Storage   : ${STORAGE_ROOT} ${storageWritable ? '[WRITABLE]' : '[NOT WRITABLE]'}`
  );

  const [ffmpeg, ytdlp] = await Promise.all([
    checkFfmpegInstallation(true),
    checkYtdlpInstallation(true),
  ]);

  if (ffmpeg.available) {
    console.log(`FFmpeg          : ${ffmpeg.ffmpegPath} (${ffmpeg.ffmpegVersion?.split(' ').slice(0, 3).join(' ')}) [OK]`);
    console.log(`FFprobe         : ${ffmpeg.ffprobePath} [OK]`);
    console.log(`Subtitle Burn-In: ${ffmpeg.hasLibass ? 'libass supported [OK]' : 'libass not detected [WARN]'}`);
  } else {
    console.log(`FFmpeg/FFprobe  : MISSING [REQUIRED]`);
    console.log(`                  Install on Windows: winget install Gyan.FFmpeg`);
  }

  if (ytdlp.available) {
    console.log(`yt-dlp          : ${ytdlp.binaryPath} (${ytdlp.version}, source: ${ytdlp.source}) [OK]`);
  } else {
    console.log(`yt-dlp          : MISSING [NEEDED FOR YOUTUBE LINKS]`);
    console.log(`                  Install on Windows: winget install yt-dlp.yt-dlp`);
  }

  const geminiOk = isGeminiConfigured();
  console.log(
    `Gemini API Key  : ${geminiOk ? 'Configured in server environment [OK]' : 'Not set yet (add GEMINI_API_KEY in .env for AI clip discovery)'}`
  );
  console.log('');

  if (!storageWritable || !ffmpeg.available) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Environment check failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
