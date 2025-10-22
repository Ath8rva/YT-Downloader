class YouTubeDownloader {
    constructor() {
        this.initializeElements();
        this.attachEventListeners();
        this.videoInfo = null;
        this.selectedPath = null;
    }

    initializeElements() {
        this.urlInput = document.getElementById('urlInput');
        this.fetchBtn = document.getElementById('fetchBtn');
        this.videoInfoDiv = document.getElementById('videoInfo');
        this.thumbnail = document.getElementById('thumbnail');
        this.videoTitle = document.getElementById('videoTitle');
        this.videoDuration = document.getElementById('videoDuration');
        this.formatSelect = document.getElementById('formatSelect');
        this.outputPath = document.getElementById('outputPath');
        this.browseBtn = document.getElementById('browseBtn');
        this.downloadBtn = document.getElementById('downloadBtn');
        this.status = document.getElementById('status');
        
        // Progress elements
        this.progressContainer = document.getElementById('progressContainer');
        this.progressText = document.getElementById('progressText');
        this.progressPercent = document.getElementById('progressPercent');
        this.progressFill = document.getElementById('progressFill');
        this.downloadSpeed = document.getElementById('downloadSpeed');
        this.eta = document.getElementById('eta');
    }

    attachEventListeners() {
        this.fetchBtn.addEventListener('click', () => this.fetchVideoInfo());
        this.browseBtn.addEventListener('click', () => this.selectDownloadPath());
        this.downloadBtn.addEventListener('click', () => this.downloadVideo());
        this.formatSelect.addEventListener('change', () => this.updateDownloadButton());
        this.urlInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.fetchVideoInfo();
        });
    }

    async fetchVideoInfo() {
        const url = this.urlInput.value.trim();
        if (!url) {
            this.showStatus('Please enter a YouTube URL', 'error');
            return;
        }

        if (!this.isValidYouTubeUrl(url)) {
            this.showStatus('Please enter a valid YouTube URL', 'error');
            return;
        }

        this.setButtonLoading(this.fetchBtn, true);
        this.hideStatus();

        try {
            const result = await window.electronAPI.getVideoInfo(url);
            
            if (result.success) {
                this.videoInfo = result.data;
                this.displayVideoInfo();
                this.populateFormatOptions();
                this.showStatus('Video information loaded successfully!', 'success');
            } else {
                this.showStatus(`Error: ${result.error}`, 'error');
            }
        } catch (error) {
            this.showStatus(`Failed to fetch video info: ${error.message}`, 'error');
        } finally {
            this.setButtonLoading(this.fetchBtn, false);
        }
    }

    displayVideoInfo() {
        this.thumbnail.src = this.videoInfo.thumbnail;
        this.videoTitle.textContent = this.videoInfo.title;
        this.videoDuration.textContent = this.formatDuration(this.videoInfo.duration);
        this.videoInfoDiv.classList.remove('hidden');
    }

    populateFormatOptions() {
        this.formatSelect.innerHTML = '<option value="">Select quality...</option>';
        
        const formats = this.videoInfo.formats;
        const videoFormats = formats.filter(f => f.vcodec !== 'none' && f.acodec !== 'none');
        const audioFormats = formats.filter(f => f.vcodec === 'none' && f.acodec !== 'none');
        
        // Add video formats
        if (videoFormats.length > 0) {
            const videoGroup = document.createElement('optgroup');
            videoGroup.label = 'Video + Audio';
            
            // Group formats by quality to avoid duplicates
            const qualityGroups = {};
            videoFormats.forEach(format => {
                const quality = format.quality;
                if (!qualityGroups[quality]) {
                    qualityGroups[quality] = [];
                }
                qualityGroups[quality].push(format);
            });
            
            // Sort qualities and pick best format for each
            Object.keys(qualityGroups)
                .map(q => parseInt(q))
                .filter(q => !isNaN(q) && q > 0)
                .sort((a, b) => b - a) // Descending order
                .forEach(quality => {
                    const formatsForQuality = qualityGroups[quality];
                    // Pick the best format (prefer mp4, then by filesize)
                    const bestFormat = formatsForQuality.sort((a, b) => {
                        if (a.ext === 'mp4' && b.ext !== 'mp4') return -1;
                        if (b.ext === 'mp4' && a.ext !== 'mp4') return 1;
                        return (b.filesize || 0) - (a.filesize || 0);
                    })[0];
                    
                    const option = document.createElement('option');
                    option.value = bestFormat.format_id;
                    
                    const size = bestFormat.filesize ? this.formatFileSize(bestFormat.filesize) : '';
                    const codec = bestFormat.vcodec ? ` (${bestFormat.vcodec.split('.')[0]})` : '';
                    option.textContent = `${quality}p - ${bestFormat.ext.toUpperCase()}${codec} ${size}`;
                    videoGroup.appendChild(option);
                });
            
            this.formatSelect.appendChild(videoGroup);
        }
        
        // Add audio formats
        if (audioFormats.length > 0) {
            const audioGroup = document.createElement('optgroup');
            audioGroup.label = 'Audio Only';
            
            audioFormats.forEach(format => {
                const option = document.createElement('option');
                option.value = format.format_id;
                const size = format.filesize ? this.formatFileSize(format.filesize) : '';
                option.textContent = `Audio - ${format.ext.toUpperCase()} ${size}`;
                audioGroup.appendChild(option);
            });
            
            this.formatSelect.appendChild(audioGroup);
        }
    }



    async selectDownloadPath() {
        try {
            const path = await window.electronAPI.selectDownloadPath();
            if (path) {
                this.selectedPath = path;
                this.outputPath.value = path;
                this.updateDownloadButton();
            }
        } catch (error) {
            this.showStatus(`Failed to select path: ${error.message}`, 'error');
        }
    }

    async downloadVideo() {
        if (!this.selectedPath || !this.formatSelect.value) {
            this.showStatus('Please select both format and download location', 'error');
            return;
        }

        this.setButtonLoading(this.downloadBtn, true);
        this.showProgress(true);
        this.hideStatus();

        // Set up progress listener
        const progressHandler = (event, progressData) => {
            console.log('Received progress:', progressData);
            
            // Update progress text based on status or parts
            if (progressData.status) {
                this.progressText.textContent = progressData.status;
            } else if (progressData.totalParts > 1) {
                this.progressText.textContent = `Downloading part ${progressData.currentPart}/${progressData.totalParts}...`;
            } else {
                this.progressText.textContent = 'Downloading...';
            }
            
            this.updateProgress(progressData);
        };
        
        // Real progress tracking - no simulation needed
        
        window.electronAPI.onDownloadProgress(progressHandler);

        try {
            const result = await window.electronAPI.downloadVideo({
                url: this.urlInput.value.trim(),
                formatId: this.formatSelect.value,
                outputPath: this.selectedPath
            });

            if (result.success) {
                // Progress should already be at 100% from the real progress events
                setTimeout(() => {
                    this.showStatus('Download completed successfully!', 'success');
                    this.showProgress(false);
                }, 1000);
            } else {
                this.showStatus(`Download failed: ${result.error}`, 'error');
                this.showProgress(false);
            }
        } catch (error) {
            this.showStatus(`Download error: ${error.message}`, 'error');
            this.showProgress(false);
        } finally {
            window.electronAPI.removeDownloadProgressListener(progressHandler);
            this.setButtonLoading(this.downloadBtn, false);
        }
    }

    updateDownloadButton() {
        const hasFormat = this.formatSelect.value !== '';
        const hasPath = this.selectedPath !== null;
        this.downloadBtn.disabled = !(hasFormat && hasPath);
    }

    setButtonLoading(button, loading) {
        if (loading) {
            button.classList.add('loading');
            button.disabled = true;
            button.querySelector('.spinner').classList.remove('hidden');
        } else {
            button.classList.remove('loading');
            button.disabled = false;
            button.querySelector('.spinner').classList.add('hidden');
        }
    }

    showStatus(message, type) {
        this.status.textContent = message;
        this.status.className = `status ${type}`;
        this.status.classList.remove('hidden');
    }

    hideStatus() {
        this.status.classList.add('hidden');
    }

    isValidYouTubeUrl(url) {
        const patterns = [
            /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\/.+/,
            /^https?:\/\/(www\.)?youtube\.com\/watch\?v=.+/,
            /^https?:\/\/youtu\.be\/.+/
        ];
        return patterns.some(pattern => pattern.test(url));
    }

    formatDuration(seconds) {
        if (!seconds) return 'Unknown duration';
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const secs = seconds % 60;
        
        if (hours > 0) {
            return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        }
        return `${minutes}:${secs.toString().padStart(2, '0')}`;
    }

    formatFileSize(bytes) {
        if (!bytes) return '';
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(1024));
        return `(${(bytes / Math.pow(1024, i)).toFixed(1)} ${sizes[i]})`;
    }

    showProgress(show) {
        if (show) {
            this.progressContainer.classList.remove('hidden');
            this.resetProgress();
        } else {
            this.progressContainer.classList.add('hidden');
        }
    }

    resetProgress() {
        this.progressText.textContent = 'Preparing download...';
        this.progressPercent.textContent = '0%';
        this.progressFill.style.width = '0%';
        this.downloadSpeed.textContent = '';
        this.eta.textContent = '';
    }

    updateProgress({ percent, speed, eta }) {
        this.progressPercent.textContent = `${Math.round(percent)}%`;
        this.progressFill.style.width = `${percent}%`;
        
        if (percent > 0) {
            this.progressText.textContent = 'Downloading...';
        }
        
        if (speed) {
            this.downloadSpeed.textContent = `Speed: ${speed}`;
        }
        
        if (eta && eta !== '00:00') {
            this.eta.textContent = `ETA: ${eta}`;
        }
    }


}

// Initialize the app when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new YouTubeDownloader();
});