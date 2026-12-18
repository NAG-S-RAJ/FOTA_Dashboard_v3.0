const SERVER = "https://fota-server-v3-0.onrender.com";
const packageFiles = ["vsp.bin", "dp.bin", "sig.bin"];
const packageList = document.getElementById("packageList");
const packageListStatus = document.getElementById("packageListStatus");
const refreshPackageList = document.getElementById("refreshPackageList");
const packageUpload = document.getElementById("packageUpload");
const packageUploadFields = document.getElementById("packageUploadFields");
const packageFolder = document.getElementById("packageFolder");
const packageSelection = document.getElementById("packageSelection");
const publishPackage = document.getElementById("publishPackage");
const packageUploadStatus = document.getElementById("packageUploadStatus");
const uploadUnconfirmed = "Publication could not be confirmed. Refresh the repository before retrying.";
let maxFileBytes = 0;
let listRefresh;

function packageMessage(element, text, state = "") {
    element.textContent = text;
    element.classList.toggle("platformError", state === "error");
    element.dataset.state = state;
}

async function packageRequest(path, options = { cache: "no-store", signal: AbortSignal.timeout(25000) }) {
    const response = await fetch(SERVER + path, options);
    if (!response.headers.get("content-type")?.includes("application/json")) {
        throw new Error(options.method === "POST" ? uploadUnconfirmed : "The server did not return package data.");
    }
    const result = await response.json();
    if (!response.ok) throw new Error(campaignResponseMessage(result, "The package request failed."));
    return result;
}

function packageFileSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
    return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
}

async function loadPackageFiles(name, panel) {
    panel.dataset.loading = "true";
    packageMessage(panel.firstElementChild, "Loading files...");
    try {
        const result = await packageRequest(`/packages/${encodeURIComponent(name)}`);
        if (result.package_name !== name || !Array.isArray(result.files) ||
            result.files.some(file => typeof file?.name !== "string" || !Number.isSafeInteger(file.size) || file.size < 0) ||
            !Array.isArray(result.missing) || result.missing.some(file => !packageFiles.includes(file))) {
            throw new Error("The server returned an invalid file list.");
        }
        panel.lastElementChild.replaceChildren(...result.files.map(file => {
            const item = document.createElement("li");
            const label = document.createElement("code");
            label.textContent = file.name;
            const size = document.createElement("small");
            size.textContent = packageFileSize(file.size);
            item.append(label, size);
            return item;
        }));
        packageMessage(panel.firstElementChild, result.missing.length
            ? `Missing or empty: ${result.missing.join(", ")}.` : "All three required files are present.",
        result.missing.length ? "error" : "success");
        panel.dataset.loaded = "true";
    } catch (error) {
        packageMessage(panel.firstElementChild, `${error.message} Close and reopen to retry.`, "error");
    } finally {
        delete panel.dataset.loading;
    }
}

async function downloadPackage(name, button) {
    button.disabled = true;
    button.textContent = "Downloading...";
    try {
        const response = await fetch(`${SERVER}/packages/${encodeURIComponent(name)}/download`,
            { cache: "no-store", signal: AbortSignal.timeout(120000) });
        if (!response.ok) {
            const result = response.headers.get("content-type")?.includes("application/json") ? await response.json() : {};
            throw new Error(campaignResponseMessage(result, "The package download failed."));
        }
        if (!response.headers.get("content-type")?.includes("application/zip")) {
            throw new Error("The server did not return a package archive.");
        }
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement("a");
        link.href = url;
        link.download = `${name}.zip`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
        const message = error.name === "TimeoutError" || error instanceof TypeError
            ? "The server could not be reached." : error.message;
        packageMessage(packageListStatus, `Unable to download ${name}: ${message}`, "error");
    } finally {
        button.disabled = false;
        button.textContent = "Download";
    }
}

function packageListItem(name) {
    const item = document.createElement("li");
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const label = document.createElement("span");
    label.textContent = name;
    const download = document.createElement("button");
    download.type = "button";
    download.className = "secondary packageDownload";
    download.textContent = "Download";
    download.setAttribute("aria-label", `Download ${name} as zip`);
    download.addEventListener("click", event => {
        event.preventDefault();
        downloadPackage(name, download);
    });
    summary.append(label, download);
    const panel = document.createElement("div");
    panel.className = "packageFiles";
    const status = document.createElement("p");
    status.className = "packageMessage";
    status.setAttribute("role", "status");
    panel.append(status, document.createElement("ul"));
    details.append(summary, panel);
    details.addEventListener("toggle", () => {
        if (details.open && !panel.dataset.loaded && !panel.dataset.loading) loadPackageFiles(name, panel);
    });
    item.append(details);
    return item;
}

function loadPackageList() {
    if (!listRefresh) listRefresh = refreshFolders().finally(() => { listRefresh = null; });
    return listRefresh;
}

async function refreshFolders() {
    refreshPackageList.disabled = true;
    packageMessage(packageListStatus, "Loading package folders...");
    try {
        const result = await packageRequest("/packages");
        if (!Array.isArray(result.packages) || result.packages.some(name => typeof name !== "string" || !name)) {
            throw new Error("The server returned an invalid package list.");
        }
        packageList.replaceChildren(...result.packages.map(packageListItem));
        const count = result.packages.length;
        packageMessage(packageListStatus, count ? `${count} package ${count === 1 ? "folder" : "folders"}` : "No package folders found.");
    } catch (error) {
        const stale = packageList.childElementCount ? " Showing the last loaded folders." : "";
        packageMessage(packageListStatus, `Unable to load package folders: ${error.message}${stale}`, "error");
    } finally {
        refreshPackageList.disabled = false;
    }
}

async function loadPackageRepository() {
    try {
        const result = await packageRequest("/package_repository");
        if (typeof result.repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(result.repository) ||
            !Number.isSafeInteger(result.max_file_bytes) || result.max_file_bytes < 1 || typeof result.upload_enabled !== "boolean") {
            throw new Error("The server returned invalid repository settings.");
        }
        const link = document.getElementById("packageRepositoryLink");
        link.href = `https://github.com/${result.repository}`;
        link.textContent = result.repository;
        link.hidden = false;
        maxFileBytes = result.max_file_bytes;
        document.getElementById("packageSizeLimit").textContent = `Maximum ${packageFileSize(maxFileBytes)} per file.`;
        packageUploadFields.disabled = !result.upload_enabled;
        packageMessage(packageUploadStatus, result.upload_enabled ? "" :
            "Uploads are disabled. Ask an administrator to configure the server's GitHub token.");
    } catch (error) {
        packageMessage(packageUploadStatus, `Upload availability could not be checked: ${error.message} Reload the page to retry.`, "error");
    }
}

function selectedPackage() {
    const files = [...packageFolder.files];
    if (!files.length) throw new Error("Choose a package folder.");
    const name = files[0].webkitRelativePath.split("/")[0];
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/.test(name)) {
        throw new Error("Use a folder name that starts with a letter or number and contains only letters, numbers, dots, underscores or hyphens.");
    }
    if (files.length !== packageFiles.length || packageFiles.some(filename =>
        !files.some(file => file.name === filename && file.webkitRelativePath === `${name}/${filename}`))) {
        throw new Error("The folder must contain exactly vsp.bin, dp.bin and sig.bin at its top level.");
    }
    for (const file of files) {
        if (!file.size) throw new Error(`${file.name} is empty.`);
        if (file.size > maxFileBytes) throw new Error(`${file.name} exceeds ${packageFileSize(maxFileBytes)}.`);
    }
    return { name, files };
}

function updatePackageSelection() {
    try {
        const selection = selectedPackage();
        packageMessage(packageSelection, `${selection.name}: 3 files ready to publish.`);
        publishPackage.disabled = false;
        return selection;
    } catch (error) {
        publishPackage.disabled = true;
        packageMessage(packageSelection, error.message, "error");
        return null;
    }
}

packageUpload.addEventListener("submit", async event => {
    event.preventDefault();
    if (packageUploadFields.disabled) return;
    const selection = updatePackageSelection();
    if (!selection) return;
    const body = new FormData();
    body.append("package_name", selection.name);
    for (const file of selection.files) body.append("files", file, file.name);
    packageUploadFields.disabled = true;
    packageMessage(packageUploadStatus, `Publishing ${selection.name}...`);
    try {
        const result = await packageRequest("/packages", {
            method: "POST", body
        });
        if (result.status !== "created" || result.package_name !== selection.name) throw new Error(uploadUnconfirmed);
        packageUpload.reset();
        publishPackage.disabled = true;
        packageMessage(packageSelection, "");
        packageMessage(packageUploadStatus, `Published ${selection.name} to GitHub.`, "success");
        if (listRefresh) await listRefresh;
        await loadPackageList();
    } catch (error) {
        const message = error instanceof TypeError || error instanceof SyntaxError ? uploadUnconfirmed : error.message;
        packageMessage(packageUploadStatus, message, "error");
    } finally {
        packageUploadFields.disabled = false;
    }
});

packageFolder.addEventListener("change", updatePackageSelection);
refreshPackageList.addEventListener("click", loadPackageList);
loadPackageRepository();
loadPackageList();
