const exportStatus = document.getElementById("export-status");
const importStatus = document.getElementById("import-status");
const fileInput = document.getElementById("file");
const importButton = document.getElementById("import");

const auth_sites = {
	"https://www.reddit.com/": "Reddit",
	"https://www.epicgames.com/": "Epic Games",
	"https://www.amazon.com/": "Amazon",
	"https://my.ucf.edu/": "MyUCF",
	"https://github.com/": "GitHub"
};

const siteContainer = document.getElementById("site-checkboxes");

for (const site of Object.keys(auth_sites)) {
	const label = document.createElement("label");
	const checkbox = document.createElement("input");
	
	checkbox.type = "checkbox";
	checkbox.value = site;
	checkbox.className = "site-checkbox";
	
	label.appendChild(checkbox);
	label.appendChild(document.createTextNode(" " + auth_sites[site]));
	
	siteContainer.appendChild(label);
	siteContainer.appendChild(document.createElement("br"));
}

// Open extension
document.getElementById("open-extension").addEventListener("click", async () => {
	console.log("clicked")
	chrome.runtime.sendMessage({action: "open-extension"});
});

// Export selected sites only.
document.getElementById("export").addEventListener("click", async () => {
	const selectedSites = [
		...document.querySelectorAll(".site-checkbox:checked")
	].map(cb => cb.value);
	
	if (selectedSites.length === 0) {
		exportStatus.textContent = "Please select at least one site.";
		return;
	}
	
	exportStatus.textContent = "Reading cookies…";
	try {
		for (const site of selectedSites) {
			const cookies = await chrome.cookies.getAll({url: site});
			const records = cookies.map(cookie => {
				const item = {
					name: cookie.name,
					domain: cookie.domain,
					path: cookie.path,
					secure: cookie.secure,
					httpOnly: cookie.httpOnly,
					sameSite: cookie.sameSite,
					session: cookie.session,
					expirationDate: cookie.expirationDate ?? null,
					hostOnly: cookie.hostOnly,
					value: cookie.value
				}
				return item;
			});
			const output = {
				format: "mfa-project-cookie-export",
				version: 1,
				exportedAt: new Date().toISOString(),
				source: site,
				cookieCount: records.length,
				cookies: records
			};
			const blob = new Blob([JSON.stringify(output, null, 2)], {type: "application/json"});
			const url = URL.createObjectURL(blob);
			await chrome.downloads.download({
				url,
				filename: auth_sites[site].toLowerCase() + "-cookies.json",
				saveAs: true
			});
			exportStatus.textContent = `Exported ${records.length} records.`;
			setTimeout(() => URL.revokeObjectURL(url), 30000);
		}
	}
	catch(e) {
		exportStatus.textContent = "Export failed: " + e.message;
	}
});

// Enable file importing
fileInput.addEventListener("change",() => {importButton.disabled =! fileInput.files.length;});

// Import selected file
importButton.addEventListener("click", async() => {
	importStatus.textContent = "Validating import file…";
	try {
		const parsed = JSON.parse(await fileInput.files[0].text());
		if (!parsed?.source || !URL.canParse(parsed.source)) {
			throw new Error("Input JSON must contain a valid 'source' URL.");
		}
		const target = new URL(parsed.source);
		const records = Array.isArray(parsed) ? parsed : parsed.cookies;
		if(!Array.isArray(records)) {
			throw new Error("Input JSON must contain a 'cookies' array.");
		}
		
		let imported = 0, skipped = 0;
		const errors = [];
		for(const cookie of records) {
			if(!cookie || typeof cookie.name !== "string" || typeof cookie.value !== "string" || !cookie.name) {
				skipped++;
				continue;
			}
			const details = {
				url: `${target.origin}${cookie.path || "/"}`,
				name: cookie.name,
				value: cookie.value,
				path: cookie.path || "/",
				secure: Boolean(cookie.secure),
				httpOnly: Boolean(cookie.httpOnly),
				sameSite:["strict", "lax", "no_restriction"].includes(cookie.sameSite) ? cookie.sameSite: "lax"
			};
			if(cookie.expirationDate && Number(cookie.expirationDate) > 0) {
				details.expirationDate = Number(cookie.expirationDate);
			}
			if(details.secure && target.protocol !== "https:") {
				skipped++; continue;
			}
			try {
				const result = await chrome.cookies.set(details);
				if(result) {
					imported++;
				}
				else {
					errors.push(`${cookie.name}: browser rejected cookie`);
				}
			}
			catch(e) {
				errors.push(`${cookie.name}: ${e.message}`);
			}
		}
		importStatus.textContent = `Import complete.\\nImported: ${imported}\\nSkipped: ${skipped}` + (errors.length ? "\\nErrors:\\n" + errors.join("\\n") : "");
		chrome.tabs.create({ url: target.toString() });
	} catch(e) {
		importStatus.textContent="Import failed: "+e.message;
	}
});