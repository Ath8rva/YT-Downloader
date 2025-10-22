# YouTube Downloader

A clean, modern Electron app for downloading YouTube videos and audio with quality selection.

## Features

- 🎥 Download YouTube videos in various qualities
- 🎵 Extract audio-only files
- 📱 Clean, responsive UI
- 🎯 Quality and format selection
- 📁 Custom download location
- ⚡ Fast downloads using yt-dlp

## Installation

1. Clone or download this project
2. Install dependencies:
   ```bash
   npm install
   ```

## Usage

1. Start the app:
   ```bash
   npm start
   ```

2. Paste a YouTube URL
3. Click "Fetch Info" to load video details
4. Select your preferred quality/format
5. Choose download location
6. Click "Download"

## Development

Run in development mode with DevTools:
```bash
npm run dev
```

## Building

Create distributable packages:
```bash
npm run build
```

## Requirements

- Node.js 16+
- yt-dlp (automatically handled by yt-dlp-wrap)

## Supported Formats

- **Video**: MP4, WebM, MKV (various qualities)
- **Audio**: MP3, M4A, WebM (audio-only)

## Note

This app uses yt-dlp for downloading, which respects YouTube's terms of service. Please use responsibly and only download content you have permission to download.