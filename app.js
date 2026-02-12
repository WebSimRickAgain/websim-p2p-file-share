import Peer from 'https://esm.sh/peerjs@1.5.2';
import JSZip from 'https://esm.sh/jszip@3.10.1';

let peer = null;
let myFiles = new Map();
let connections = new Map();

// Initialize peer
function initPeer() {
  peer = new Peer();
  
  peer.on('open', (id) => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?peer=${id}`;
    document.getElementById('share-id').value = shareUrl;
    showStatus('Ready to share files');
  });

  peer.on('connection', (conn) => {
    setupConnection(conn);
  });

  peer.on('error', (err) => {
    console.error('Peer error:', err);
    showStatus('Connection error: ' + err.type);
  });
}

function setupConnection(conn) {
  connections.set(conn.peer, conn);

  conn.on('open', () => {
    showStatus('Connected to peer');
  });

  conn.on('data', (data) => {
    if (data.type === 'request-list') {
      const fileList = Array.from(myFiles.values()).map(f => ({
        name: f.name,
        size: f.size,
        type: f.type
      }));
      conn.send({ type: 'file-list', files: fileList });
    } else if (data.type === 'request-file') {
      const file = myFiles.get(data.fileName);
      if (file) {
        sendFileInChunks(conn, file);
      }
    }
  });

  conn.on('close', () => {
    connections.delete(conn.peer);
    showStatus('Peer disconnected');
  });
}

function sendFileInChunks(conn, file) {
  const chunkSize = 16384; // 16KB chunks
  let offset = 0;

  const reader = new FileReader();
  
  reader.onload = () => {
    conn.send({
      type: 'file-chunk',
      fileName: file.name,
      chunk: reader.result,
      offset: offset,
      total: file.size
    });

    offset += chunkSize;
    if (offset < file.size) {
      readNextChunk();
    } else {
      conn.send({
        type: 'file-complete',
        fileName: file.name
      });
    }
  };

  function readNextChunk() {
    const slice = file.slice(offset, offset + chunkSize);
    reader.readAsArrayBuffer(slice);
  }

  readNextChunk();
}

// Copy share link
document.getElementById('copy-link').addEventListener('click', () => {
  const input = document.getElementById('share-id');
  input.select();
  navigator.clipboard.writeText(input.value);
  showStatus('Link copied to clipboard!');
});

// File upload
document.getElementById('file-input').addEventListener('change', (e) => {
  const files = Array.from(e.target.files);
  
  files.forEach(file => {
    myFiles.set(file.name, file);
  });

  updateFileList();
  e.target.value = '';
  showStatus(`Added ${files.length} file(s)`);
});

// Folder upload
document.getElementById('folder-input').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files);
  
  if (files.length === 0) return;

  showStatus('Zipping folder...');

  // Get folder name from the first file's path
  const folderName = files[0].webkitRelativePath.split('/')[0];
  
  const zip = new JSZip();
  
  // Add all files to zip maintaining folder structure
  for (const file of files) {
    const path = file.webkitRelativePath;
    zip.file(path, file);
  }

  // Generate the zip file
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const zipFile = new File([zipBlob], `${folderName}.zip`, { type: 'application/zip' });
  
  myFiles.set(zipFile.name, zipFile);
  updateFileList();
  e.target.value = '';
  showStatus(`Added folder "${folderName}" (${files.length} files, ${formatBytes(zipBlob.size)})`);
});

function updateFileList() {
  const filesList = document.getElementById('files-list');
  
  if (myFiles.size === 0) {
    filesList.innerHTML = '<div class="empty-state">No files selected</div>';
    return;
  }

  filesList.innerHTML = Array.from(myFiles.entries()).map(([name, file]) => `
    <div class="file-item">
      <div class="file-info">
        <div class="file-name">${name}</div>
        <div class="file-meta">${formatBytes(file.size)}</div>
      </div>
      <div class="file-actions">
        <button class="btn-remove" data-name="${name}">Remove</button>
      </div>
    </div>
  `).join('');

  filesList.querySelectorAll('.btn-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      myFiles.delete(btn.dataset.name);
      updateFileList();
      showStatus('File removed');
    });
  });
}

// Connect to friend
document.getElementById('connect-btn').addEventListener('click', () => {
  const input = document.getElementById('friend-id').value.trim();
  const urlParams = new URLSearchParams(new URL(input).search);
  const peerId = urlParams.get('peer');

  if (!peerId) {
    showStatus('Invalid link');
    return;
  }

  const conn = peer.connect(peerId);
  setupDownloadConnection(conn);
});

function setupDownloadConnection(conn) {
  const remoteFiles = new Map();
  const downloadingFiles = new Map();

  conn.on('open', () => {
    showStatus('Connected! Requesting file list...');
    conn.send({ type: 'request-list' });
  });

  conn.on('data', (data) => {
    if (data.type === 'file-list') {
      displayRemoteFiles(data.files, conn);
    } else if (data.type === 'file-chunk') {
      handleFileChunk(data, downloadingFiles);
    } else if (data.type === 'file-complete') {
      completeFileDownload(data.fileName, downloadingFiles);
    }
  });
}

function displayRemoteFiles(files, conn) {
  const remoteFilesList = document.getElementById('remote-files');

  if (files.length === 0) {
    remoteFilesList.innerHTML = '<div class="empty-state">No files available</div>';
    return;
  }

  remoteFilesList.innerHTML = files.map(file => `
    <div class="file-item">
      <div class="file-info">
        <div class="file-name">${file.name}</div>
        <div class="file-meta">${formatBytes(file.size)}</div>
      </div>
      <div class="file-actions">
        <button class="btn-download" data-name="${file.name}">Download</button>
      </div>
    </div>
  `).join('');

  remoteFilesList.querySelectorAll('.btn-download').forEach(btn => {
    btn.addEventListener('click', () => {
      const fileName = btn.dataset.name;
      btn.disabled = true;
      btn.textContent = 'Downloading...';
      conn.send({ type: 'request-file', fileName });
    });
  });

  showStatus(`Found ${files.length} file(s)`);
}

function handleFileChunk(data, downloadingFiles) {
  if (!downloadingFiles.has(data.fileName)) {
    downloadingFiles.set(data.fileName, []);
  }
  
  downloadingFiles.get(data.fileName).push(data.chunk);
}

function completeFileDownload(fileName, downloadingFiles) {
  const chunks = downloadingFiles.get(fileName);
  if (!chunks) return;

  const blob = new Blob(chunks);
  const url = URL.createObjectURL(blob);
  
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  
  URL.revokeObjectURL(url);
  downloadingFiles.delete(fileName);
  showStatus(`Downloaded ${fileName}`);
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
}

function showStatus(message) {
  const status = document.getElementById('status');
  status.textContent = message;
  status.classList.add('show');
  setTimeout(() => status.classList.remove('show'), 3000);
}

// Auto-connect if peer ID in URL
const urlParams = new URLSearchParams(window.location.search);
const autoPeer = urlParams.get('peer');
if (autoPeer) {
  setTimeout(() => {
    document.getElementById('friend-id').value = window.location.href;
    document.getElementById('connect-btn').click();
  }, 2000);
}

// Initialize
initPeer();
updateFileList();