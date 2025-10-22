const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const YTDlpWrap = require('yt-dlp-wrap').default;

let mainWindow;
let ytDlp;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 800,
        height: 600,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.js')
        },
        icon: path.join(__dirname, 'assets', 'icon.png'),
        titleBarStyle: 'default',
        resizable: true,
        minWidth: 600,
        minHeight: 500
    });

    mainWindow.loadFile(path.join(__dirname, 'index.html'));

    if (process.argv.includes('--dev')) {
        mainWindow.webContents.openDevTools();
    }
}

app.whenReady().then(() => {
    createWindow();

    // Initialize yt-dlp
    ytDlp = new YTDlpWrap();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// IPC handlers
ipcMain.handle('get-video-info', async (event, url) => {
    try {
        const info = await ytDlp.getVideoInfo(url);

        // Debug: log video formats and audio tracks
        const videoFormats = info.formats.filter(f => f.vcodec !== 'none' && f.acodec !== 'none');
        const audioFormats = info.formats.filter(f => f.vcodec === 'none' && f.acodec !== 'none');

        console.log('Video formats:', videoFormats.slice(0, 5).map(f => ({
            format_id: f.format_id,
            height: f.height,
            quality: f.quality,
            format_note: f.format_note,
            vcodec: f.vcodec,
            acodec: f.acodec,
            language: f.language,
            ext: f.ext,
            filesize: f.filesize
        })));

        console.log('Combined vs Video-only formats:');
        videoFormats.slice(0, 10).forEach(f => {
            const hasAudio = f.acodec && f.acodec !== 'none';
            console.log(`${f.format_id}: ${f.height}p, hasAudio: ${hasAudio}, size: ${f.filesize || 'unknown'}`);
        });

        console.log('Audio formats:', audioFormats.slice(0, 10).map(f => ({
            format_id: f.format_id,
            format_note: f.format_note,
            acodec: f.acodec,
            language: f.language,
            ext: f.ext
        })));

        // Check if English audio is available
        const hasEnglishAudio = audioFormats.some(f =>
            f.language === 'en' ||
            f.language === 'eng' ||
            f.format_note?.toLowerCase().includes('english') ||
            !f.language // No language usually means original/default
        );
        console.log('Has English audio available:', hasEnglishAudio);

        return {
            success: true,
            data: {
                title: info.title,
                duration: info.duration,
                thumbnail: info.thumbnail,
                formats: (() => {
                    // First filter out unwanted formats
                    const filtered = info.formats.filter(format => {
                        // Filter out storyboard and other unwanted formats
                        if (format.format_note?.includes('storyboard') ||
                            format.format_id?.startsWith('sb')) {
                            return false;
                        }
                        return true;
                    });

                    // Deduplicate by base format ID (remove language variants)
                    const uniqueFormats = new Map();

                    filtered.forEach(format => {
                        const baseId = format.format_id?.split('-')[0];

                        if (!uniqueFormats.has(baseId)) {
                            uniqueFormats.set(baseId, format);
                        } else {
                            // Replace if current format is better (no suffix or -0 suffix)
                            const existing = uniqueFormats.get(baseId);
                            if (!format.format_id?.includes('-') || format.format_id?.endsWith('-0')) {
                                uniqueFormats.set(baseId, format);
                            }
                        }
                    });

                    return Array.from(uniqueFormats.values());
                })()
                    .map(format => {
                        // Better quality detection with standard resolution mapping
                        let quality;
                        if (format.vcodec === 'none') {
                            quality = 'audio';
                        } else if (format.format_note && format.format_note.includes('p')) {
                            const match = format.format_note.match(/(\d+)p/);
                            quality = match ? parseInt(match[1]) : 'unknown';
                        } else if (format.height) {
                            // Map heights to standard resolutions
                            if (format.height >= 2160) quality = 2160;
                            else if (format.height >= 1440) quality = 1440;
                            else if (format.height >= 1080) quality = 1080;
                            else if (format.height >= 720) quality = 720;
                            else if (format.height >= 480) quality = 480;
                            else if (format.height >= 360) quality = 360;
                            else if (format.height >= 240) quality = 240;
                            else if (format.height >= 144) quality = 144;
                            else quality = format.height;
                        } else {
                            quality = 'unknown';
                        }

                        return {
                            format_id: format.format_id,
                            ext: format.ext,
                            quality: quality,
                            filesize: format.filesize,
                            vcodec: format.vcodec,
                            acodec: format.acodec,
                            format_note: format.format_note
                        };
                    })
            }
        };
    } catch (error) {
        return {
            success: false,
            error: error.message
        };
    }
});

ipcMain.handle('select-download-path', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        properties: ['openDirectory']
    });

    return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle('download-video', async (event, { url, formatId, outputPath }) => {
    return new Promise((resolve) => {
        // Always ensure we get the original/English audio track
        let formatString = formatId;

        console.log('Original format ID:', formatId);

        // Handle audio selection based on format type
        const baseId = parseInt(formatId.split('-')[0]);

        // Combined formats that already have correct audio (don't modify these)
        const combinedFormats = [18, 22, 37, 38, 43, 44, 45, 46];

        if (!combinedFormats.includes(baseId)) {
            // This is a video-only format that needs separate audio
            // Try format 140 (English M4A) first, then fallback to best available
            formatString = `${formatId}+140/${formatId}+bestaudio[language=en]/${formatId}+bestaudio[ext=m4a]/${formatId}+bestaudio`;
        }

        console.log(`Format ${formatId} (baseId: ${baseId}) -> Using format string: ${formatString}`);

        console.log('Modified format string:', formatString);

        const options = [
            '-f', formatString,
            '-o', path.join(outputPath, '%(title)s.%(ext)s'),
            '--newline',
            '--progress',
            '--merge-output-format', 'mp4'
        ];

        // No language selection - yt-dlp will use the original/default audio

        options.push(url);

        console.log('Starting download with spawn and options:', options);
        console.log('Format string being used:', formatString);

        // Use spawn directly for better control over stdout/stderr
        const ytDlpProcess = spawn('yt-dlp', options, {
            stdio: ['pipe', 'pipe', 'pipe']
        });

        let downloadParts = new Set();
        let totalParts = 0;
        let completedParts = 0;

        // Listen for progress updates from stdout
        ytDlpProcess.stdout.on('data', (data) => {
            const output = data.toString();
            console.log('yt-dlp stdout:', output);

            const lines = output.split('\n');
            for (const line of lines) {
                // Track download parts
                if (line.includes('[download] Destination:')) {
                    const filename = line.split('Destination: ')[1];
                    if (filename) {
                        downloadParts.add(filename.trim());
                        totalParts = downloadParts.size;
                        console.log(`Found download part: ${filename.trim()}, total parts: ${totalParts}`);
                    }
                }

                // Track current downloading file
                if (line.includes('[download]') && line.includes('%')) {
                    const percentMatch = line.match(/(\d+\.?\d*)%/);
                    const speedMatch = line.match(/at\s+(\S+)/);
                    const etaMatch = line.match(/ETA\s+(\d+:\d+)/);

                    if (percentMatch) {
                        const partProgress = parseFloat(percentMatch[1]);

                        // Calculate overall progress
                        let overallProgress;
                        if (totalParts > 1) {
                            overallProgress = (completedParts / totalParts * 100) + (partProgress / totalParts);
                        } else {
                            overallProgress = partProgress;
                        }

                        const progressData = {
                            percent: Math.min(overallProgress, 99),
                            speed: speedMatch ? speedMatch[1] : '',
                            eta: etaMatch ? etaMatch[1] : '',
                            currentPart: completedParts + 1,
                            totalParts: Math.max(totalParts, 1)
                        };

                        console.log('Sending progress:', progressData);
                        event.sender.send('download-progress', progressData);
                    }
                }

                // Track completed parts
                if (line.includes('[download] 100%')) {
                    completedParts++;
                    console.log(`Part completed. ${completedParts}/${totalParts} parts done.`);
                }

                // Track merging/post-processing
                if (line.includes('[Merger]') || line.includes('[ffmpeg]')) {
                    event.sender.send('download-progress', {
                        percent: 95,
                        speed: '',
                        eta: '',
                        status: 'Merging files...'
                    });
                }
            }
        });

        // Listen for errors from stderr
        ytDlpProcess.stderr.on('data', (data) => {
            const output = data.toString();
            console.log('yt-dlp stderr:', output);

            // Some progress might be in stderr too
            if (output.includes('%')) {
                const percentMatch = output.match(/(\d+\.?\d*)%/);
                if (percentMatch) {
                    const percent = parseFloat(percentMatch[1]);
                    event.sender.send('download-progress', {
                        percent: Math.min(percent, 99),
                        speed: '',
                        eta: ''
                    });
                }
            }
        });

        ytDlpProcess.on('close', (code) => {
            console.log(`yt-dlp process exited with code ${code}`);
            if (code === 0) {
                // Send final 100% progress
                event.sender.send('download-progress', {
                    percent: 100,
                    speed: '',
                    eta: '',
                    status: 'Download complete!'
                });
                resolve({ success: true });
            } else {
                resolve({ success: false, error: `Process exited with code ${code}` });
            }
        });

        ytDlpProcess.on('error', (error) => {
            console.error('yt-dlp spawn error:', error);
            resolve({ success: false, error: error.message });
        });
    });
});