chrome.runtime.onMessage.addListener((message, sender, response) => {
	if (message.action === "open-extension") {
		chrome.tabs.create({url: chrome.runtime.getURL("popup.html")});
	}
});