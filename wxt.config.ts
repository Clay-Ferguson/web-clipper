import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'Web Clipper',
    description: 'Save the selected part of a web page as Markdown, with a copy of the whole page, in one click.',
    minimum_chrome_version: '120',
    permissions: [
      'activeTab',
      'scripting',
      'storage',
      'downloads',
      'downloads.ui',
      'contextMenus',
      'pageCapture',
      'offscreen',
    ],
    // Needed to find the selection inside cross-origin frames, and to download
    // images the browser does not already have in memory.
    host_permissions: ['<all_urls>'],
    // Clicking the icon opens the editor for the last clip; clipping is only in the context menu.
    action: { default_title: 'Markdown: Edit Last Clip' },
  },
});
