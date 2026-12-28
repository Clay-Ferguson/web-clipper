import {
  folderError,
  getFolder,
  getSeparateImages,
  normalizeFolder,
  setFolder,
  setSeparateImages,
} from '@/utils/settings';

const form = document.querySelector<HTMLFormElement>('#form')!;
const input = document.querySelector<HTMLInputElement>('#folder')!;
const separateImages = document.querySelector<HTMLInputElement>('#separate-images')!;
const preview = document.querySelector<HTMLElement>('#preview')!;
const status = document.querySelector<HTMLElement>('#status')!;

function refresh(): void {
  const error = folderError(input.value);
  preview.textContent = normalizeFolder(input.value);
  status.textContent = error ?? '';
  status.className = error ? 'error' : '';
}

input.addEventListener('input', refresh);
separateImages.addEventListener('change', refresh);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  refresh();
  if (folderError(input.value)) return;
  try {
    await setFolder(input.value);
    await setSeparateImages(separateImages.checked);
    input.value = normalizeFolder(input.value);
    status.textContent = 'Saved.';
  } catch (error) {
    status.className = 'error';
    status.textContent = `Could not save: ${error instanceof Error ? error.message : error}`;
  }
});

void Promise.all([getFolder(), getSeparateImages()]).then(([folder, images]) => {
  input.value = folder;
  separateImages.checked = images;
  refresh();
});
