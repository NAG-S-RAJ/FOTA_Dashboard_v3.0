function parseSgwEndpoint(value) {
    const text = String(value || "").trim();
    const ipv4 = text.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?$/);
    const ipv6 = text.match(/^\[([^\]]+)\](?::(\d+))?$/);
    const match = ipv4 || ipv6;
    return match ? { address: match[1], port: match[2] || "" } : { address: text, port: "" };
}

function parseSgwTrafficLog(line, position) {
    const envelope = String(line).match(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\s+\[SGW\]\[TRAFFIC\]\s+vin=(\S+)\s+(.*)$/);
    if (!envelope) return null;

    const captured = envelope[3].match(/^(\d{2}:\d{2}:\d{2}(?:\.\d+)?)\s+(.*)$/);
    const summary = captured ? captured[2] : envelope[3];
    const segments = summary.split(" | ");
    const ethernet = segments[0] || "";
    const macs = ethernet.match(/^(.*?)\s+->\s+(.*?)(?:\s+VLAN\s+\d+\s+prio\s+\d+.*)?$/);
    const network = segments.find(part => /^IPv[46] /.test(part)) || "";
    const addresses = network.match(/^IPv[46]\s+(.+?)\s+->\s+(.+)$/);
    const source = parseSgwEndpoint(addresses ? addresses[1] : macs?.[1] || "");
    const destination = parseSgwEndpoint(addresses ? addresses[2] : macs?.[2] || "");
    const transport = segments.find(part => /^(TCP|UDP|ICMPv6|ICMP)(?:\s|$)/.test(part)) || "";
    const application = segments.find(part => /^(DoIP|UDS|SOME\/IP|DNS|HTTPS|HTTP|SSH|NTP|DHCP|mDNS)\b/i.test(part)) || "";
    const protocol = application.match(/^(DoIP|UDS|SOME\/IP-SD|SOME\/IP|DNS|HTTPS|HTTP|SSH|NTP|DHCP|mDNS)/i)?.[1] ||
        transport.match(/^(ICMPv6|ICMP|TCP|UDP)/)?.[1] || segments.find(part => /^ARP\b/.test(part))?.split(" ")[0] ||
        (network ? network.split(" ")[0] : "Ethernet");
    const length = segments.at(-1)?.match(/^(\d+) bytes$/)?.[1] || "";

    return {
        id: position, time: captured?.[1] || "",
        source, destination, ethernet, network, transport, application, protocol, length,
        info: segments.slice(1).filter(part => part !== network && !/^\d+ bytes$/.test(part)).join(" | ") || summary,
        summary, raw: envelope[3]
    };
}

if (document.getElementById("trafficRows")) {
    const server = "https://fota-server-v3-0.onrender.com";
    const rows = document.getElementById("trafficRows");
    const tableScroll = document.getElementById("trafficTableScroll");
    const search = document.getElementById("trafficSearch");
    const protocol = document.getElementById("trafficProtocol");
    const details = document.getElementById("trafficDetails");
    const count = document.getElementById("trafficCount");
    const selected = document.getElementById("trafficSelected");
    const omitted = document.getElementById("trafficOmitted");
    const status = document.getElementById("trafficStatus");
    const statusDot = document.getElementById("trafficStatusDot");
    const updated = document.getElementById("trafficUpdated");
    let packets = [];
    let selectedKey = null;
    let lastLogs = null;
    let loading = false;
    let everLoaded = false;

    function setTrafficStatus(label, state) {
        status.textContent = label;
        statusDot.dataset.state = state;
    }

    function makeCell(text) {
        const cell = document.createElement("td");
        cell.textContent = text || "-";
        cell.title = text || "";
        return cell;
    }

    function detailGroup(title, entries, open = false) {
        const group = document.createElement("details");
        group.className = "trafficDetailGroup";
        group.open = open;
        const heading = document.createElement("summary");
        heading.textContent = title;
        group.append(heading);
        const list = document.createElement("dl");
        entries.filter(([, value]) => value !== "" && value != null).forEach(([label, value]) => {
            const term = document.createElement("dt");
            const description = document.createElement("dd");
            term.textContent = label;
            description.textContent = value;
            list.append(term, description);
        });
        group.append(list);
        return group;
    }

    function showDetails(packet) {
        details.replaceChildren();
        selected.textContent = packet ? `No. ${packet.id}` : "";
        if (!packet) {
            const empty = document.createElement("p");
            empty.className = "trafficEmptyDetail";
            empty.textContent = "No packet selected.";
            details.append(empty);
            return;
        }
        details.append(detailGroup(`Summary ${packet.id}${packet.length ? ` / ${packet.length} bytes` : ""}`, [
            ["Capture time", packet.time], ["Protocol", packet.protocol]
        ], true));
        if (packet.ethernet) details.append(detailGroup("Ethernet", [["Direction", packet.ethernet]], true));
        if (packet.network) details.append(detailGroup(packet.network.split(" ")[0], [
            ["Source", packet.source.address], ["Source port", packet.source.port],
            ["Destination", packet.destination.address], ["Destination port", packet.destination.port]
        ], true));
        if (packet.transport) details.append(detailGroup(packet.transport.split(" ")[0], [["Summary", packet.transport]], true));
        if (packet.application) details.append(detailGroup(packet.protocol, [["Summary", packet.application]], true));
        const rawGroup = document.createElement("details");
        rawGroup.className = "trafficDetailGroup";
        const rawHeading = document.createElement("summary");
        rawHeading.textContent = "Original log";
        const raw = document.createElement("pre");
        raw.className = "trafficDetailRaw";
        raw.textContent = packet.raw;
        rawGroup.append(rawHeading, raw);
        details.append(rawGroup);
    }

    function matchesProtocol(packet, selectedProtocol) {
        if (!selectedProtocol) return true;
        if (selectedProtocol === "TCP" || selectedProtocol === "UDP") return packet.transport.startsWith(selectedProtocol);
        if (selectedProtocol === "ICMP") return packet.protocol.startsWith("ICMP");
        if (selectedProtocol === "SOME/IP") return packet.protocol.startsWith("SOME/IP");
        if (selectedProtocol === "UDS") return packet.protocol === "UDS" || /\bUDS\b/.test(packet.application);
        if (selectedProtocol === "HTTP") return packet.protocol === "HTTP" || packet.protocol === "HTTPS";
        return packet.protocol.toLowerCase() === selectedProtocol.toLowerCase();
    }

    function renderPackets() {
        const filter = search.value.trim().toLowerCase();
        const filtered = packets.filter(packet => matchesProtocol(packet, protocol.value) &&
            (!filter || packet.raw.toLowerCase().includes(filter)));
        const follow = tableScroll.scrollHeight - tableScroll.scrollTop - tableScroll.clientHeight < 24;
        const focusedKey = document.activeElement?.closest("tr[data-packet]")?.dataset.packet;
        const fragment = document.createDocumentFragment();
        if (!filtered.length) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");
            cell.colSpan = 7;
            cell.className = "trafficEmpty";
            cell.textContent = !everLoaded ? "Waiting for SGW traffic..." : packets.length ? "No matching packets." : "No SGW packets received.";
            row.append(cell);
            fragment.append(row);
        }
        filtered.forEach(packet => {
            const row = document.createElement("tr");
            row.dataset.packet = packet.key;
            row.dataset.selected = String(packet.key === selectedKey);
            row.tabIndex = 0;
            row.setAttribute("aria-label", `Packet ${packet.id}, ${packet.protocol}, ${packet.source.address} to ${packet.destination.address}`);
            row.append(makeCell(String(packet.id)), makeCell(packet.time), makeCell(packet.source.address),
                       makeCell(packet.destination.address));
            const protocolCell = document.createElement("td");
            const protocolLabel = document.createElement("span");
            protocolLabel.className = "trafficProtocol";
            protocolLabel.dataset.protocol = packet.protocol;
            protocolLabel.textContent = packet.protocol;
            protocolCell.append(protocolLabel);
            row.append(protocolCell, makeCell(packet.length), makeCell(packet.info));
            fragment.append(row);
        });
        rows.replaceChildren(fragment);
        if (focusedKey) {
            const focusedRow = [...rows.querySelectorAll("tr[data-packet]")].find(row => row.dataset.packet === focusedKey);
            focusedRow?.focus({ preventScroll: true });
        }
        count.textContent = `${filtered.length} shown / ${packets.length} available`;
        if (follow) tableScroll.scrollTop = tableScroll.scrollHeight;
    }

    function selectPacket(row) {
        const packet = packets.find(item => item.key === row.dataset.packet);
        if (!packet) return;
        selectedKey = packet.key;
        rows.querySelectorAll("tr[data-packet]").forEach(item => { item.dataset.selected = String(item === row); });
        showDetails(packet);
    }

    rows.addEventListener("click", event => {
        const row = event.target.closest("tr[data-packet]");
        if (row) selectPacket(row);
    });
    rows.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const row = event.target.closest("tr[data-packet]");
        if (row) { event.preventDefault(); selectPacket(row); }
    });
    [search, protocol].forEach(input => input.addEventListener("input", renderPackets));
    document.getElementById("trafficClear").addEventListener("click", () => {
        search.value = "";
        protocol.value = "";
        renderPackets();
    });

    async function refreshTraffic() {
        if (loading) return;
        loading = true;
        try {
            const response = await fetch(server + "/logs", { cache: "no-store", signal: AbortSignal.timeout(10000) });
            if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "Access denied" : "Server unavailable");
            const data = await response.json();
            if (!Array.isArray(data)) throw new Error("Invalid response");
            const serialized = JSON.stringify(data);
            everLoaded = true;
            if (serialized !== lastLogs) {
                const occurrences = new Map();
                packets = [];
                data.forEach(line => {
                    const packet = parseSgwTrafficLog(line, packets.length + 1);
                    if (!packet) return;
                    const occurrence = occurrences.get(packet.raw) || 0;
                    occurrences.set(packet.raw, occurrence + 1);
                    packet.key = `${packet.raw}\n${occurrence}`;
                    packets.push(packet);
                });
                omitted.hidden = !data.some(line => /\[SGW\]\[TRAFFIC_SUMMARIZED\]/.test(String(line)));
                lastLogs = serialized;
                if (selectedKey) {
                    const selectedPacket = packets.find(packet => packet.key === selectedKey);
                    if (!selectedPacket) {
                        selectedKey = null;
                        showDetails(null);
                    } else {
                        selected.textContent = `No. ${selectedPacket.id}`;
                        const frameHeading = details.querySelector("details summary");
                        if (frameHeading) frameHeading.textContent = `Summary ${selectedPacket.id}${selectedPacket.length ? ` / ${selectedPacket.length} bytes` : ""}`;
                    }
                }
                renderPackets();
            }
            setTrafficStatus("Live", "live");
            updated.textContent = "Updated " + new Date().toLocaleTimeString();
        } catch (error) {
            setTrafficStatus(error.message === "Access denied" ? "Access denied" : "Unavailable", "offline");
            if (!everLoaded) {
                rows.replaceChildren();
                const row = document.createElement("tr");
                const cell = document.createElement("td");
                cell.colSpan = 7;
                cell.className = "trafficEmpty";
                cell.textContent = error.message === "Access denied" ? "Access to activity logs was denied." : "Unable to load SGW traffic.";
                row.append(cell);
                rows.append(row);
            }
        } finally {
            loading = false;
        }
    }

    refreshTraffic();
    setInterval(refreshTraffic, 2000);
}