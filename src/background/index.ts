declare const __TEST__: boolean;

// Service Worker：打开侧边栏、按需注入 Content Script。无业务状态（随时可能被浏览器停止）。

async function setupPanel() {
  if (chrome.sidePanel?.setPanelBehavior) {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  void setupPanel();
  if (details.reason === 'install' && !__TEST__) {
    // 首次安装：打开档案管理页，引导建档
    void chrome.runtime.openOptionsPage();
  }
});
chrome.runtime.onStartup.addListener(() => void setupPanel());

chrome.tabs.onRemoved.addListener((id) => void chrome.storage.session.remove('panel:' + id));
chrome.tabs.onUpdated.addListener((id, change) => {
  if (change.status === 'loading' || change.url) void chrome.storage.session.remove('panel:' + id);
});

// 侧边栏不可用时（部分浏览器）：点击图标打开独立小窗口，功能相同
chrome.action.onClicked.addListener(async (tab) => {
  if (chrome.sidePanel?.open && tab.windowId !== undefined) {
    try {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      return;
    } catch {
      /* 落到小窗口 */
    }
  }
  const url = chrome.runtime.getURL(`panel.html?tabId=${tab.id ?? ''}&popup=1`);
  await chrome.windows.create({ url, type: 'popup', width: 440, height: 820 });
});

void setupPanel();
