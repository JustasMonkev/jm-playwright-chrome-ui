// An extension page opened in a tab must not be mistaken for a popup.
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL('manifest.json') }));
