import { initializeApp } from 'https://esm.sh/firebase@10.7.1/app';
import { getStorage, ref, uploadBytesResumable, getDownloadURL, listAll, deleteObject, getMetadata } from 'https://esm.sh/firebase@10.7.1/storage';

let storage = null;
let app = null;

// Load saved config
const savedConfig = localStorage.getItem('firebaseConfig');
if (savedConfig) {
  try {
    const config = JSON.parse(savedConfig);
    initFirebase(config);
  } catch (e) {
    console.error('Invalid saved config');
  }
}

document.getElementById('save-config').addEventListener('click', () => {
  const configText = document.getElementById('firebase-config').value.trim();
  try {
    const config = JSON.parse(configText);
    localStorage.setItem('firebaseConfig', configText);
    initFirebase(config);
  } catch (e) {
    alert('Invalid JSON configuration. Please check your Firebase config.');
  }
});

function initFirebase(config) {
  try {
    app = initializeApp(config);
    storage = getStorage(app);
    document.getElementById('config-section').style.display = 'none';
    document.getElementById('app-section').style.display = 'block';
    loadFiles();
  } catch (e) {
    alert('Failed to initialize Firebase. Please check your configuration.');
    console.error(e);
  }
}

document.getElementById('file-input').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files);
  if (files.length === 0) return;

  document.getElementById('upload-progress').style.display = 'block';

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    await uploadFile(file, i + 1, files.length);
  }

  document.getElementById('upload-progress').style.display = 'none';
  e.target.value = '';
  loadFiles();
});

async function uploadFile(file, current, total) {
  const fileName = file.webkitRelativePath || file.name;
  const storageRef = ref(storage, `uploads/${fileName}`);
  
  document.getElementById('current-file').textContent = `${current}/${total}: ${fileName}`;
  document.getElementById('progress-percent').textContent = '0%';
  document.getElementById('progress-fill').style.width = '0%';

  const uploadTask = uploadBytesResumable(storageRef, file);

  return new Promise((resolve, reject) => {
    uploadTask.on('state_changed',
      (snapshot) => {
        const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
        document.getElementById('progress-percent').textContent = Math.round(progress) + '%';
        document.getElementById('progress-fill').style.width = progress + '%';
      },
      (error) => {
        console.error('Upload error:', error);
        reject(error);
      },
      () => {
        resolve();
      }
    );
  });
}

async function loadFiles() {
  const listRef = ref(storage, 'uploads/');
  const filesList = document.getElementById('files-list');
  
  filesList.innerHTML = '<div class="empty-state">Loading...</div>';

  try {
    const res = await listAll(listRef);
    
    if (res.items.length === 0) {
      filesList.innerHTML = '<div class="empty-state">No files uploaded yet</div>';
      return;
    }

    const filesData = await Promise.all(
      res.items.map(async (itemRef) => {
        const metadata = await getMetadata(itemRef);
        const url = await getDownloadURL(itemRef);
        return { itemRef, metadata, url };
      })
    );

    filesData.sort((a, b) => 
      new Date(b.metadata.timeCreated) - new Date(a.metadata.timeCreated)
    );

    filesList.innerHTML = filesData.map(({ itemRef, metadata, url }) => `
      <div class="file-item">
        <div class="file-info">
          <div class="file-name">${itemRef.name}</div>
          <div class="file-meta">
            ${formatBytes(metadata.size)} • ${new Date(metadata.timeCreated).toLocaleString()}
          </div>
        </div>
        <div class="file-actions">
          <button class="btn-download" data-url="${url}" data-name="${itemRef.name}">Download</button>
          <button class="btn-delete" data-path="${itemRef.fullPath}">Delete</button>
        </div>
      </div>
    `).join('');

    // Add event listeners
    filesList.querySelectorAll('.btn-download').forEach(btn => {
      btn.addEventListener('click', () => {
        const link = document.createElement('a');
        link.href = btn.dataset.url;
        link.download = btn.dataset.name;
        link.click();
      });
    });

    filesList.querySelectorAll('.btn-delete').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (confirm('Delete this file?')) {
          const fileRef = ref(storage, btn.dataset.path);
          await deleteObject(fileRef);
          loadFiles();
        }
      });
    });

  } catch (error) {
    console.error('Error loading files:', error);
    filesList.innerHTML = '<div class="empty-state">Error loading files</div>';
  }
}

document.getElementById('refresh-files').addEventListener('click', loadFiles);

function formatBytes(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
}