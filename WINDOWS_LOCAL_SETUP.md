# Cutline — Local Windows Setup Guide

Run Cutline directly on your Windows 10/11 laptop so **React, Express, SQLite, FFmpeg, FFprobe, and yt-dlp** all execute locally on your machine and residential network.

## Prerequisites (Windows)

Install these three tools once in PowerShell:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Gyan.FFmpeg
winget install yt-dlp.yt-dlp
```

> Cutline automatically searches `PATH`, WinGet (`Links` and `Packages`), Scoop, Chocolatey, Python `Scripts`, `C:\ffmpeg\bin`, and `C:\yt-dlp` — so tools installed via `winget` are detected automatically even before refreshing your PATH.

## First-Time Setup

1. Download/extract (or clone) this project folder anywhere on your Windows PC (paths with spaces such as `C:\Users\Your Name\Documents\Cutline` are fully supported).
2. Double-click **`setup.bat`** (or run `.\setup.ps1` in PowerShell).
   - Installs Node packages (`npm install`).
   - Creates a local `.env` file bound to `127.0.0.1` (private to your PC).
   - Verifies Node.js, FFmpeg, FFprobe, `yt-dlp`, and storage permissions.
3. Open **`.env`** in Notepad and configure your settings:
   - **`GEMINI_API_KEY`** — Paste your Gemini API key (stays strictly on your local backend server; never sent to the browser).
   - **`STORAGE_DIR`** *(optional)* — Defaults to `./storage` inside the project folder. You can point it to any local folder (for example, `STORAGE_DIR="D:\Cutline Videos"`).
   - **`YTDLP_COOKIES_FROM_BROWSER`** *(optional)* — Set to `chrome`, `edge`, or `firefox` only if a YouTube video requires sign-in or age verification.

## Daily Launch (One Click)

Double-click **`start.bat`**.

- Runs a quick local environment check (`npm run doctor`).
- Starts the unified Express backend + React frontend on **`http://localhost:3000`** in one window.
- Automatically opens Cutline in your default browser once the backend health check passes.
- Keep the terminal window open while editing; press `Ctrl+C` or close the window to stop.

## Useful Commands

| Command | Purpose |
| --- | --- |
| `npm run doctor` | Verify Node, FFmpeg, FFprobe, `yt-dlp`, storage folder, and Gemini key status |
| `npm run dev` | Start the local studio server directly from a terminal |
| `npm test` | Run automated unit tests |
| `npm run build` | Build production frontend bundle |

## Troubleshooting

- **`yt-dlp` or `FFmpeg` not detected:** Run `npm run doctor` or click **Re-check Tools** in **Settings**. If you placed executables in a custom folder, set `YTDLP_PATH`, `FFMPEG_PATH`, or `FFPROBE_PATH` in `.env` (quotes around paths with spaces are handled automatically).
- **YouTube asks for sign-in / bot check on a specific link:** Add `YTDLP_COOKIES_FROM_BROWSER=chrome` (or `edge` / `firefox`) to `.env` and restart `start.bat`.
- **Port 3000 already in use:** Change `PORT="3001"` in `.env` and relaunch `start.bat`.
