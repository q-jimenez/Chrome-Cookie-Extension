const siteContainer = document.getElementById("site-checkboxes");
const exportStatus = document.getElementById("export-status");
const importStatus = document.getElementById("import-status");
const fileInput = document.getElementById("file");
const nameContainer = document.getElementById("name-checkboxes");
const importButton = document.getElementById("import");

const auth_sites = {
	"https://reddit.com/": "Reddit",
	"https://epicgames.com/": "Epic Games",
	"https://amazon.com/": "Amazon",
	"https://my.ucf.edu/": "MyUCF",
	"https://github.com/": "GitHub"
};

const optional_cookies = {
	"__cf_bm": "Cloudflare bot-management cookies"
};

for(const site of Object.keys(auth_sites)) {
	const label = document.createElement("label");
	const checkbox = document.createElement("input");
	
	checkbox.type = "checkbox";
	checkbox.className = "site-checkbox";
	checkbox.value = site;
	
	label.appendChild(checkbox);
	label.appendChild(document.createTextNode(" " + auth_sites[site]));
	
	siteContainer.appendChild(label);
	siteContainer.appendChild(document.createElement("br"));
}

// Open extension
document.getElementById("open-extension").addEventListener("click", async () => {
	chrome.runtime.sendMessage({action: "open-extension"});
});

// Export selected sites only.
document.getElementById("export").addEventListener("click", async () => {
	const selectedSites = Array.from(
		siteContainer.querySelectorAll(".site-checkbox:checked"),
		(cb => cb.value)
	);
	
	if(selectedSites.length === 0) {
		exportStatus.textContent = "Please select at least one site.";
		return;
	}
	
	exportStatus.textContent = "Reading cookies…";
	try {
		for(const site of selectedSites) {
			const cookies = await chrome.cookies.getAll({
				domain: new URL(site).hostname,
				partitionKey: {}
			});
			const output = {
				format: "mfa-project-cookie-export",
				version: 1,
				exportedAt: new Date().toISOString(),
				source: site,
				cookieCount: cookies.length,
				cookies: cookies
			};
			const blob = new Blob([JSON.stringify(output, null, 2)], {type: "application/json"});
			const url = URL.createObjectURL(blob);
			await chrome.downloads.download({
				url,
				filename: auth_sites[site].toLowerCase().replaceAll(/\s+/g, "-") + "-cookies.json",
				saveAs: true
			});
			exportStatus.textContent = `Exported ${cookies.length} records.`;
			setTimeout(() => URL.revokeObjectURL(url), 30000);
		}
	}
	catch(e) {
		exportStatus.textContent = "Export failed: " + e.message;
	}
});

// Validate import file
let records, num_records, num_optional, target;
fileInput.addEventListener("change", async () => {
	function clearRecords() {
		records = undefined;
		num_records = 0;
		num_optional = Object.fromEntries(
			Object.keys(optional_cookies).map(key => [key, 0])
		);
		target = undefined;
		nameContainer.replaceChildren();
		nameContainer.disabled = true;
		importButton.disabled = true;
	}
	clearRecords();
	importStatus.textContent = "Validating import file…";
	try {
		if (!fileInput?.files?.length) {
			importStatus.textContent = "";
			return;
		}
		const parsed = JSON.parse(await fileInput.files[0].text());
		if(!parsed?.source || !URL.canParse(parsed.source)) {
			throw new Error("Input JSON must contain a valid 'source' URL.");
		}
		target = new URL(parsed.source);
		records = Array.isArray(parsed) ? parsed : parsed.cookies;
		if(!Array.isArray(records)) {
			throw new Error("Input JSON must contain a 'cookies' array.");
		}
		num_records = records.length;
		for(const name of Object.keys(optional_cookies)) {
			for(const cookie of records) {
				if(cookie && typeof cookie.name === "string" && cookie.name === name) {
					num_optional[name]++;
					if (num_optional[name] > 1) {
						continue;
					}
					const label = document.createElement("label");
					const checkbox = document.createElement("input");
					
					checkbox.type = "checkbox";
					checkbox.className = "name-checkbox";
					checkbox.value = name;
					
					label.title = optional_cookies[name];
					label.appendChild(checkbox);
					label.appendChild(document.createTextNode(" " + name));
					
					nameContainer.appendChild(label);
					nameContainer.appendChild(document.createElement("br"));
					nameContainer.disabled = false;
				}
			}
		}
		importButton.disabled = false;
		importStatus.textContent = `Found ${records.length} records.`;
	}
	catch(e) {
		clearRecords();
		importStatus.textContent = "Cannot Import: " + e.message;
	}
});

nameContainer.addEventListener("change", (e) => {
	if(!e.target.matches(".name-checkbox")) {
		return;
	}
	num_records += e.target.checked ? -num_optional[e.target.value] : num_optional[e.target.value];
	importStatus.textContent = `Found ${num_records} records.`;
});

// Import selected file
importButton.addEventListener("click", async () => {
	importStatus.textContent = "Importing Cookies…";
	const excludedCookies = Array.from(
		nameContainer.querySelectorAll(".name-checkbox:checked"),
		(cb => cb.value)
	);
	try {
		let imported = 0, skipped = 0;
		const errors = [];
		for(const cookie of records) {
			if(!cookie || typeof cookie.name !== "string" || typeof cookie.value !== "string" || !cookie.name || excludedCookies.includes(cookie.name)) {
				skipped++;
				continue;
			}
			const domain = (cookie.domain || target.hostname).replace(/^\./, "");
			const protocol = Boolean(cookie.secure) ? "https:" : "http:";
			const path = cookie.path || "/";
			const details = {
				url: `${protocol}//${domain}${path}`,
				name: cookie.name,
				value: cookie.value,
				path: path,
				secure: Boolean(cookie.secure),
				httpOnly: Boolean(cookie.httpOnly)
			};
			if(cookie.hostOnly === false && cookie.domain && !cookie.name.startsWith("__Host-")) {
				details.domain = cookie.domain;
			}
			if(["strict", "lax", "no_restriction"].includes(cookie.sameSite)) {
				details.sameSite = cookie.sameSite;
			}
			if(!cookie.session && cookie.expirationDate && Number(cookie.expirationDate) > 0) {
				details.expirationDate = Number(cookie.expirationDate);
			}
			if(cookie.partitionKey && typeof cookie.partitionKey === "object") {
				details.partitionKey = cookie.partitionKey;
			}
			try {
				await chrome.cookies.set(details);
				imported++;
			}
			catch(e) {
				errors.push(`${cookie.name}: ${e.message}`);
				skipped++;
			}
		}
		importStatus.textContent = `Found ${records.length} records.\nImported ${imported} records.\nSkipped ${skipped} records.` + (errors.length ? "\nErrors:\n\t" + errors.join("\n\t") : "");
		chrome.tabs.create({url: target.origin});
	} catch(e) {
		importStatus.textContent = "Import failed: " + e.message;
	}
});