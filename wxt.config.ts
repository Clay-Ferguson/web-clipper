import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'Web Clipper',
    description: 'Save the selected part of a web page as Markdown, with its images, in one click.',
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
    action: { default_title: 'Clip selection to Markdown' },
    commands: {
      // "_execute_action" behaves exactly like clicking the toolbar icon.
      _execute_action: { suggested_key: { default: 'Alt+Shift+C' } },
    },
  },
});
