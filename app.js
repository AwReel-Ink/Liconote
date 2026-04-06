/* ============================================================
   LiCoNote - Application Logic - Version 1.0.1
   ============================================================ */

(function () {
    'use strict';

    // ==================== DATABASE ====================
    const DB_NAME = 'LiCoNoteDB';
    const DB_VERSION = 1;
    let db = null;

    function openDB() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = (e) => {
                const d = e.target.result;
                if (!d.objectStoreNames.contains('clients')) {
                    const store = d.createObjectStore('clients', { keyPath: 'id' });
                    store.createIndex('nom', 'nom', { unique: false });
                }
                if (!d.objectStoreNames.contains('rdvs')) {
                    const store = d.createObjectStore('rdvs', { keyPath: 'id' });
                    store.createIndex('clientId', 'clientId', { unique: false });
                }
                if (!d.objectStoreNames.contains('travaux')) {
                    const store = d.createObjectStore('travaux', { keyPath: 'id' });
                    store.createIndex('clientId', 'clientId', { unique: false });
                }
                if (!d.objectStoreNames.contains('settings')) {
                    d.createObjectStore('settings', { keyPath: 'key' });
                }
            };
            req.onsuccess = (e) => {
                db = e.target.result;
                resolve(db);
            };
            req.onerror = (e) => reject(e.target.error);
        });
    }

    function dbTransaction(storeName, mode) {
        return db.transaction(storeName, mode).objectStore(storeName);
    }

    function dbPut(storeName, data) {
        return new Promise((resolve, reject) => {
            const req = dbTransaction(storeName, 'readwrite').put(data);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    function dbGet(storeName, key) {
        return new Promise((resolve, reject) => {
            const req = dbTransaction(storeName, 'readonly').get(key);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    function dbGetAll(storeName) {
        return new Promise((resolve, reject) => {
            const req = dbTransaction(storeName, 'readonly').getAll();
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    function dbDelete(storeName, key) {
        return new Promise((resolve, reject) => {
            const req = dbTransaction(storeName, 'readwrite').delete(key);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    }

    function dbClear(storeName) {
        return new Promise((resolve, reject) => {
            const req = dbTransaction(storeName, 'readwrite').clear();
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    }

    function dbGetByIndex(storeName, indexName, value) {
        return new Promise((resolve, reject) => {
            const store = dbTransaction(storeName, 'readonly');
            const idx = store.index(indexName);
            const req = idx.getAll(value);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    function uid() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
    }

    // ==================== STATE ====================
    let currentClientId = null;
    let confirmCallback = null;
    let removalTimers = {}; // rdvId -> timeoutId

    // ==================== THEMES ====================
    const THEMES = [
        { id: 'ocean', name: 'Océan', bg: 'linear-gradient(135deg,#1a2a3a,#4A90D9)' },
        { id: 'forest', name: 'Forêt', bg: 'linear-gradient(135deg,#162618,#4CAF50)' },
        { id: 'dusk', name: 'Crépuscule', bg: 'linear-gradient(135deg,#271a3a,#9C27B0)' },
        { id: 'sun', name: 'Soleil', bg: 'linear-gradient(135deg,#2a2210,#FF9800)' },
        { id: 'cherry', name: 'Cerise', bg: 'linear-gradient(135deg,#2c1218,#E91E63)' },
        { id: 'arctic', name: 'Arctique', bg: 'linear-gradient(135deg,#e8eef4,#0288D1)' },
        { id: 'sand', name: 'Sable', bg: 'linear-gradient(135deg,#f5f0e8,#8D6E63)' },
        { id: 'neon', name: 'Néon', bg: 'linear-gradient(135deg,#0a0a0a,#00E676)' },
        { id: 'lavender', name: 'Lavande', bg: 'linear-gradient(135deg,#f0e8f5,#7E57C2)' },
        { id: 'midnight', name: 'Minuit', bg: 'linear-gradient(135deg,#080810,#5C6BC0)' },
        { id: 'coral', name: 'Corail', bg: 'linear-gradient(135deg,#2c1e1a,#FF7043)' },
        { id: 'steel', name: 'Acier', bg: 'linear-gradient(135deg,#1e1e22,#78909C)' },
        { id: 'emerald', name: 'Émeraude', bg: 'linear-gradient(135deg,#122420,#26A69A)' },
        { id: 'rose', name: 'Rose', bg: 'linear-gradient(135deg,#faf0f4,#EC407A)' },
        { id: 'graphite', name: 'Graphite', bg: 'linear-gradient(135deg,#2a2a2a,#BDBDBD)' },
    ];

    // ==================== DOM REFS ====================
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    // Views
    const viewHome = $('#viewHome');
    const viewAllNotifs = $('#viewAllNotifs');
    const viewClients = $('#viewClients');
    const viewClientForm = $('#viewClientForm');
    const viewClientDetail = $('#viewClientDetail');

    // ==================== NAVIGATION ====================
    function showView(view) {
        $$('.view').forEach(v => v.classList.remove('active'));
        view.classList.add('active');
    }

    // ==================== MODAL ====================
    function openModal(id) {
        document.getElementById(id).classList.add('active');
    }
    function closeModal(id) {
        document.getElementById(id).classList.remove('active');
    }

    function showConfirm(title, msg) {
        return new Promise((resolve) => {
            $('#confirmTitle').textContent = title;
            $('#confirmMsg').textContent = msg;
            openModal('modalConfirm');
            confirmCallback = resolve;
        });
    }

    // ==================== FORMATTERS ====================
    function formatDate(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        return d.toLocaleDateString('fr-FR', {
            day: '2-digit', month: '2-digit', year: 'numeric'
        });
    }

    function formatDateTime(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        return d.toLocaleDateString('fr-FR', {
            day: '2-digit', month: '2-digit', year: 'numeric'
        }) + ' à ' + d.toLocaleTimeString('fr-FR', {
            hour: '2-digit', minute: '2-digit'
        });
    }

    function getInitials(nom, prenom) {
        return ((nom?.[0] || '') + (prenom?.[0] || '')).toUpperCase() || '?';
    }

    // ==================== NOTIFICATIONS ====================
    async function loadNotifications(limit) {
        const rdvs = await dbGetAll('rdvs');
        const clients = await dbGetAll('clients');
        const clientMap = {};
        clients.forEach(c => clientMap[c.id] = c);

        // Tri: ceux avec date de rdv d'abord (par date rdv asc), puis sans date (par date création asc)
        rdvs.sort((a, b) => {
            const aDate = a.rdvDate || null;
            const bDate = b.rdvDate || null;
            if (aDate && bDate) return new Date(aDate) - new Date(bDate);
            if (aDate && !bDate) return -1;
            if (!aDate && bDate) return 1;
            return new Date(a.createdAt) - new Date(b.createdAt);
        });

        const result = limit ? rdvs.slice(0, limit) : rdvs;
        return result.map(r => ({ ...r, client: clientMap[r.clientId] }));
    }

    async function renderHomeNotifications() {
        const notifs = await loadNotifications(5);
        const list = $('#notifList');
        const empty = $('#notifEmpty');
        const zone = $('#notificationZone');

        list.innerHTML = '';

        if (notifs.length === 0) {
            zone.classList.add('collapsed');
            empty.style.display = 'block';
            return;
        }

        zone.classList.remove('collapsed');
        empty.style.display = 'none';

        notifs.forEach(n => {
            list.appendChild(createNotifItem(n));
        });
    }

    async function renderAllNotifications() {
        const notifs = await loadNotifications();
        const list = $('#allNotifList');
        const empty =  $ ('#allNotifEmpty');

        list.innerHTML = '';
        if (notifs.length === 0) {
            empty.style.display = 'block';
            return;
        }
        empty.style.display = 'none';
        notifs.forEach(n => {
            list.appendChild(createNotifItem(n));
        });
    }

    function createNotifItem(n) {
        const div = document.createElement('div');
        div.className = 'notif-item';
        div.dataset.rdvId = n.id;

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'notif-checkbox';

        const body = document.createElement('div');
        body.className = 'notif-body';

        const clientName = document.createElement('span');
        clientName.className = 'notif-client';
        clientName.textContent = n.client ? `${n.client.nom} ${n.client.prenom || ''}`.trim() : 'Client inconnu';
        clientName.addEventListener('click', () => {
            if (n.client) openClientDetail(n.client.id);
        });

        const desc = document.createElement('div');
        desc.className = 'notif-desc';
        desc.textContent = n.note;

        const dateDiv = document.createElement('div');
        dateDiv.className = 'notif-date';
        let dateText = `Créé le ${formatDateTime(n.createdAt)}`;
        if (n.rdvDate) {
            dateText += ` • RDV: ${formatDateTime(n.rdvDate)}`;
        }
        dateDiv.textContent = dateText;

        body.appendChild(clientName);
        body.appendChild(desc);
        body.appendChild(dateDiv);

        div.appendChild(cb);
        div.appendChild(body);

        // Check / uncheck logic
        cb.addEventListener('change', () => {
            if (cb.checked) {
                div.classList.add('checked');
                div.classList.add('removing');
                removalTimers[n.id] = setTimeout(async () => {
                    await dbDelete('rdvs', n.id);
                    delete removalTimers[n.id];
                    renderHomeNotifications();
                    renderAllNotifications();
                }, 4000);
            } else {
                div.classList.remove('checked');
                div.classList.remove('removing');
                if (removalTimers[n.id]) {
                    clearTimeout(removalTimers[n.id]);
                    delete removalTimers[n.id];
                }
            }
        });

        return div;
    }

    // ==================== CLIENTS ====================
    async function renderClientList(filter) {
        let clients = await dbGetAll('clients');
        if (filter) {
            const f = filter.toLowerCase();
            clients = clients.filter(c =>
                (c.nom + ' ' + (c.prenom || '')).toLowerCase().includes(f) ||
                (c.ville || '').toLowerCase().includes(f) ||
                (c.cp || '').includes(f) ||
                (c.tel || '').includes(f) ||
                (c.mail || '').toLowerCase().includes(f)
            );
        }
        clients.sort((a, b) => {
            const villeCompare = (a.ville || '').localeCompare(b.ville || '');
            if (villeCompare !== 0) return villeCompare;
            return (a.nom + ' ' + (a.prenom || '')).localeCompare(b.nom + ' ' + (b.prenom || ''));
        });

        const list = $('#clientList');
        list.innerHTML = '';

        if (clients.length === 0) {
            list.innerHTML = '<p class="empty-msg">Aucun client trouvé</p>';
            return;
        }

        clients.forEach(c => {
            const div = document.createElement('div');
            div.className = 'client-item';
            div.addEventListener('click', () => openClientDetail(c.id));

            const avatar = document.createElement('div');
            avatar.className = 'client-avatar';
            avatar.textContent = getInitials(c.nom, c.prenom);

            const info = document.createElement('div');
            info.className = 'client-info';

            const name = document.createElement('div');
            name.className = 'client-name';
            name.textContent = `${c.nom} ${c.prenom || ''}`.trim();

            const sub = document.createElement('div');
            sub.className = 'client-sub';
            const parts = [];
            if (c.ville) parts.push(c.ville);
            if (c.tel) parts.push(c.tel);
            sub.textContent = parts.join(' • ') || 'Aucune info';

            info.appendChild(name);
            info.appendChild(sub);

            const arrow = document.createElement('div');
            arrow.className = 'client-arrow';
            arrow.textContent = '›';

            div.appendChild(avatar);
            div.appendChild(info);
            div.appendChild(arrow);
            list.appendChild(div);
        });
    }

    // ==================== DETAIL CLIENT ====================
    async function openClientDetail(clientId) {
        currentClientId = clientId;
        const client = await dbGet('clients', clientId);
        if (!client) return;

        $('#detailTitle').textContent = `${client.nom} ${client.prenom || ''}`.trim();

        // Infos
        const infos = $('#detailInfos');
        infos.innerHTML = '';

        const fields = [
            { label: 'Nom', value: client.nom },
            { label: 'Prénom', value: client.prenom },
            { label: 'Adresse', value: client.adresse },
            { label: 'Ville', value: client.ville },
            { label: 'Code postal', value: client.cp },
            { label: 'Téléphone', value: client.tel, type: 'tel' },
            { label: 'Email', value: client.mail, type: 'mail' },
            { label: 'Notes', value: client.notes },
        ];

        fields.forEach(f => {
            if (!f.value) return;
            const row = document.createElement('div');
            row.className = 'detail-row';

            const label = document.createElement('span');
            label.className = 'detail-label';
            label.textContent = f.label;

            const val = document.createElement('span');
            val.className = 'detail-value';

            if (f.type === 'tel') {
                const a = document.createElement('a');
                a.href = 'tel:' + f.value;
                a.textContent = f.value;
                a.className = 'detail-link';
                val.appendChild(a);
            } else if (f.type === 'mail') {
                const a = document.createElement('a');
                a.href = 'mailto:' + f.value;
                a.textContent = f.value;
                a.className = 'detail-link';
                val.appendChild(a);
            } else {
                val.textContent = f.value;
            }

            row.appendChild(label);
            row.appendChild(val);
            infos.appendChild(row);
        });

        // Activer premier onglet
        activateTab('tabRdv');

        // Charger RDV
        await renderRdvList(clientId);
        // Charger Travaux
        await renderTravauxList(clientId);

        showView(viewClientDetail);
    }

    // ==================== ONGLETS ====================
    function activateTab(tabId) {
        $$('.tabs .tab').forEach(t => t.classList.remove('active'));
        $$('.tab-content').forEach(tc => tc.classList.remove('active'));

        const btn = $(`.tab[data-tab="${tabId}"]`);
        if (btn) btn.classList.add('active');
        const content = $(`#${tabId}`);
        if (content) content.classList.add('active');
    }

    // ==================== RDV / RAPPELS ====================
    async function renderRdvList(clientId) {
        const rdvs = await dbGetByIndex('rdvs', 'clientId', clientId);

        // Tri: ceux avec date rdv d'abord (asc), puis sans date par date création (asc premier en haut)
        rdvs.sort((a, b) => {
            const aDate = a.rdvDate || null;
            const bDate = b.rdvDate || null;
            if (aDate && bDate) return new Date(aDate) - new Date(bDate);
            if (aDate && !bDate) return -1;
            if (!aDate && bDate) return 1;
            return new Date(a.createdAt) - new Date(b.createdAt);
        });

        const list = $('#rdvList');
        list.innerHTML = '';

        if (rdvs.length === 0) {
            list.innerHTML = '<p class="empty-msg">Aucun RDV ou rappel</p>';
            return;
        }

        rdvs.forEach(r => {
            const div = document.createElement('div');
            div.className = 'rdv-item';
            div.addEventListener('click', () => openRdvModal(r));

            const icon = document.createElement('span');
            icon.className = 'rdv-icon';
            icon.textContent = r.rdvDate ? '📅' : '🔔';

            const body = document.createElement('div');
            body.className = 'rdv-body';

            const note = document.createElement('div');
            note.className = 'rdv-note';
            note.textContent = r.note;

            const dates = document.createElement('div');
            dates.className = 'rdv-dates';
            let txt = `Créé le ${formatDateTime(r.createdAt)}`;
            if (r.rdvDate) {
                txt += ` • RDV: ${formatDateTime(r.rdvDate)}`;
            }
            dates.textContent = txt;

            body.appendChild(note);
            body.appendChild(dates);
            div.appendChild(icon);
            div.appendChild(body);
            list.appendChild(div);
        });
    }

    function openRdvModal(rdv) {
        if (rdv) {
            // Édition
            $('#modalRdvTitle').textContent = 'Modifier RDV / Rappel';
            $('#rdvId').value = rdv.id;
            $('#rdvNote').value = rdv.note;
            $('#rdvDate').value = rdv.rdvDate || '';
            $('#btnDeleteRdv').style.display = 'inline-flex';
        } else {
            // Création
            $('#modalRdvTitle').textContent = 'Nouveau RDV / Rappel';
            $('#rdvForm').reset();
            $('#rdvId').value = '';
            $('#btnDeleteRdv').style.display = 'none';
        }
        openModal('modalRdv');
    }

    // ==================== TRAVAUX ====================
    async function renderTravauxList(clientId) {
        const travaux = await dbGetByIndex('travaux', 'clientId', clientId);

        // Tri: dernier réalisé en premier
        travaux.sort((a, b) => {
            const aD = a.dateRealisation || a.createdAt;
            const bD = b.dateRealisation || b.createdAt;
            return new Date(bD) - new Date(aD);
        });

        const list = $('#travauxList');
        list.innerHTML = '';

        if (travaux.length === 0) {
            list.innerHTML = '<p class="empty-msg">Aucun travail réalisé</p>';
            return;
        }

        travaux.forEach(t => {
            const div = document.createElement('div');
            div.className = 'travail-item';
            div.addEventListener('click', () => openTravailModal(t));

            const icon = document.createElement('span');
            icon.className = 'travail-icon';
            icon.textContent = '🔧';

            const body = document.createElement('div');
            body.className = 'travail-body';

            const desc = document.createElement('div');
            desc.className = 'travail-desc';
            desc.textContent = t.description;

            const date = document.createElement('div');
            date.className = 'travail-date';
            date.textContent = t.dateRealisation ? `Réalisé le ${formatDate(t.dateRealisation)}` : `Ajouté le ${formatDate(t.createdAt)}`;

            body.appendChild(desc);
            body.appendChild(date);
            div.appendChild(icon);
            div.appendChild(body);
            list.appendChild(div);
        });
    }

    function openTravailModal(travail) {
        if (travail) {
            $('#modalTravailTitle').textContent = 'Modifier le travail';
            $('#travailId').value = travail.id;
            $('#travailDesc').value = travail.description;
            $('#travailDate').value = travail.dateRealisation || '';
            $('#btnDeleteTravail').style.display = 'inline-flex';
        } else {
            $('#modalTravailTitle').textContent = 'Nouveau travail';
            $('#travailForm').reset();
            $('#travailId').value = '';
            $('#btnDeleteTravail').style.display = 'none';
        }
        openModal('modalTravail');
    }

    // ==================== FORMULAIRE CLIENT ====================
    function openClientForm(client) {
        if (client) {
            $('#formTitle').textContent = 'Modifier le client';
            $('#clientId').value = client.id;
            $('#clientNom').value = client.nom;
            $('#clientPrenom').value = client.prenom || '';
            $('#clientAdresse').value = client.adresse || '';
            $('#clientVille').value = client.ville || '';
            $('#clientCp').value = client.cp || '';
            $('#clientTel').value = client.tel || '';
            $('#clientMail').value = client.mail || '';
            $('#clientNotes').value = client.notes || '';
            $('#btnDeleteClient').style.display = 'inline-flex';
        } else {
            $('#formTitle').textContent = 'Nouveau client';
            $('#clientForm').reset();
            $('#clientId').value = '';
            $('#btnDeleteClient').style.display = 'none';
        }
        showView(viewClientForm);
    }

    // ==================== THEME ====================
    function applyTheme(themeId) {
        document.body.setAttribute('data-theme', themeId);
        dbPut('settings', { key: 'theme', value: themeId });
    }

    function renderThemeGrid() {
        const grid = $('#themeGrid');
        grid.innerHTML = '';
        THEMES.forEach(t => {
            const btn = document.createElement('button');
            btn.className = 'theme-btn';
            btn.dataset.theme = t.id;

            const preview = document.createElement('div');
            preview.className = 'theme-preview';
            preview.style.background = t.bg;

            const label = document.createElement('span');
            label.textContent = t.name;

            btn.appendChild(preview);
            btn.appendChild(label);

            btn.addEventListener('click', () => {
                applyTheme(t.id);
                $$('.theme-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
            });

            grid.appendChild(btn);
        });
    }

    async function loadTheme() {
        const setting = await dbGet('settings', 'theme');
        const themeId = setting ? setting.value : 'ocean';
        applyTheme(themeId);
        // Marquer le bouton sélectionné
        setTimeout(() => {
            $$('.theme-btn').forEach(b => {
                b.classList.toggle('selected', b.dataset.theme === themeId);
            });
        }, 100);
    }

    // ==================== IMPORT / EXPORT ====================
    async function exportData() {
        const clients = await dbGetAll('clients');
        const rdvs = await dbGetAll('rdvs');
        const travaux = await dbGetAll('travaux');
        const settings = await dbGetAll('settings');

        const data = { clients, rdvs, travaux, settings, exportDate: new Date().toISOString(), version: '1.0.0' };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = `LiCoNote_backup_${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    async function importData(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = async (e) => {
                try {
                    const data = JSON.parse(e.target.result);

                    if (!data.clients || !data.rdvs || !data.travaux) {
                        throw new Error('Format invalide');
                    }

                    // Écraser toutes les données
                    await dbClear('clients');
                    await dbClear('rdvs');
                    await dbClear('travaux');
                    await dbClear('settings');

                    for (const c of data.clients) await dbPut('clients', c);
                    for (const r of data.rdvs) await dbPut('rdvs', r);
                    for (const t of data.travaux) await dbPut('travaux', t);
                    if (data.settings) {
                        for (const s of data.settings) await dbPut('settings', s);
                    }

                    await loadTheme();
                    await renderHomeNotifications();
                    showView(viewHome);
                    closeModal('modalSettings');
                    resolve();
                } catch (err) {
                    reject(err);
                }
            };
            reader.onerror = () => reject(reader.error);
            reader.readAsText(file);
        });
    }

    // ==================== EVENT LISTENERS ====================
    function initEvents() {

        // Navigation
        $('#btnGoClients').addEventListener('click', () => {
            renderClientList();
            showView(viewClients);
        });

        $('#btnBackFromClients').addEventListener('click', () => {
            renderHomeNotifications();
            showView(viewHome);
        });

        $('#btnBackFromForm').addEventListener('click', () => {
            if (currentClientId) {
                openClientDetail(currentClientId);
            } else {
                renderClientList();
                showView(viewClients);
            }
        });

        $('#btnBackFromDetail').addEventListener('click', () => {
            currentClientId = null;
            renderClientList();
            showView(viewClients);
        });

        $('#btnBackFromNotifs').addEventListener('click', () => {
            renderHomeNotifications();
            showView(viewHome);
        });

        // Toutes les notifs
        $('#btnAllNotifs').addEventListener('click', () => {
            renderAllNotifications();
            showView(viewAllNotifs);
        });

        // Recherche
        $('#searchClient').addEventListener('input', (e) => {
            renderClientList(e.target.value);
        });

        // Ajouter client
        $('#btnAddClient').addEventListener('click', () => {
            currentClientId = null;
            openClientForm(null);
        });

        // Éditer client depuis détail
        $('#btnEditClient').addEventListener('click', async () => {
            if (!currentClientId) return;
            const client = await dbGet('clients', currentClientId);
            openClientForm(client);
        });

        // Sauvegarder client
        $('#clientForm').addEventListener('submit', async (e) => {
            e.preventDefault();

            const id = $('#clientId').value || uid();
            const client = {
                id: id,
                nom: $('#clientNom').value.trim(),
                prenom: $('#clientPrenom').value.trim(),
                adresse: $('#clientAdresse').value.trim(),
                ville: $('#clientVille').value.trim(),
                cp: $('#clientCp').value.trim(),
                tel: $('#clientTel').value.trim(),
                mail: $('#clientMail').value.trim(),
                notes: $('#clientNotes').value.trim(),
                createdAt: ($('#clientId').value) ? undefined : new Date().toISOString(),
            };

            // Si édition, garder la date de création originale
            if ($('#clientId').value) {
                const existing = await dbGet('clients', id);
                if (existing) client.createdAt = existing.createdAt;
            } else {
                client.createdAt = new Date().toISOString();
            }

            await dbPut('clients', client);
            currentClientId = id;
            openClientDetail(id);
        });

        // Supprimer client
        $('#btnDeleteClient').addEventListener('click', async () => {
            const ok = await showConfirm('Supprimer le client', 'Cette action supprimera le client et toutes ses données associées (RDV, travaux). Continuer ?');
            if (!ok) return;

            const id = $('#clientId').value;
            if (!id) return;

            // Supprimer RDV associés
            const rdvs = await dbGetByIndex('rdvs', 'clientId', id);
            for (const r of rdvs) await dbDelete('rdvs', r.id);

            // Supprimer travaux associés
            const travaux = await dbGetByIndex('travaux', 'clientId', id);
            for (const t of travaux) await dbDelete('travaux', t.id);

            await dbDelete('clients', id);
            currentClientId = null;
            renderClientList();
            showView(viewClients);
        });

        // Onglets
        $$('.tabs .tab').forEach(tab => {
            tab.addEventListener('click', () => {
                activateTab(tab.dataset.tab);
            });
        });

        // Ajouter RDV
        $('#btnAddRdv').addEventListener('click', () => {
            openRdvModal(null);
        });

        // Sauvegarder RDV
        $('#rdvForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const id = $('#rdvId').value || uid();
            const rdv = {
                id: id,
                clientId: currentClientId,
                note: $('#rdvNote').value.trim(),
                rdvDate: $('#rdvDate').value || null,
                createdAt: ($('#rdvId').value) ? undefined : new Date().toISOString(),
            };

            if ($('#rdvId').value) {
                const existing = await dbGet('rdvs', id);
                if (existing) rdv.createdAt = existing.createdAt;
            } else {
                rdv.createdAt = new Date().toISOString();
            }

            await dbPut('rdvs', rdv);
            closeModal('modalRdv');
            await renderRdvList(currentClientId);
            await renderHomeNotifications();
        });

        // Supprimer RDV
        $('#btnDeleteRdv').addEventListener('click', async () => {
            const ok = await showConfirm('Supprimer', 'Supprimer ce RDV / rappel ?');
            if (!ok) return;

            const id = $('#rdvId').value;
            if (!id) return;
            await dbDelete('rdvs', id);
            closeModal('modalRdv');
            await renderRdvList(currentClientId);
            await renderHomeNotifications();
        });

        // Fermer modal RDV
        $('#btnCloseRdv').addEventListener('click', () => closeModal('modalRdv'));

        // Ajouter travail
        $('#btnAddTravail').addEventListener('click', () => {
            openTravailModal(null);
        });

        // Sauvegarder travail
        $('#travailForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const id = $('#travailId').value || uid();
            const travail = {
                id: id,
                clientId: currentClientId,
                description: $('#travailDesc').value.trim(),
                dateRealisation: $('#travailDate').value || null,
                createdAt: ($('#travailId').value) ? undefined : new Date().toISOString(),
            };

            if ($('#travailId').value) {
                const existing = await dbGet('travaux', id);
                if (existing) travail.createdAt = existing.createdAt;
            } else {
                travail.createdAt = new Date().toISOString();
            }

            await dbPut('travaux', travail);
            closeModal('modalTravail');
            await renderTravauxList(currentClientId);
        });

        // Supprimer travail
        $('#btnDeleteTravail').addEventListener('click', async () => {
            const ok = await showConfirm('Supprimer', 'Supprimer ce travail ?');
            if (!ok) return;

            const id = $('#travailId').value;
            if (!id) return;
            await dbDelete('travaux', id);
            closeModal('modalTravail');
            await renderTravauxList(currentClientId);
        });

        // Fermer modal travail
        $('#btnCloseTravail').addEventListener('click', () => closeModal('modalTravail'));

        // Paramètres
        $('#btnSettings').addEventListener('click', () => openModal('modalSettings'));
        $('#btnCloseSettings').addEventListener('click', () => closeModal('modalSettings'));

        // Export
        $('#btnExport').addEventListener('click', exportData);

        // Import
        $('#btnImport').addEventListener('click', () => {
            $('#fileImport').click();
        });

        $('#fileImport').addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const ok = await showConfirm('Importer', 'L\'importation écrasera complètement toutes vos données actuelles. Continuer ?');
            if (!ok) {
                e.target.value = '';
                return;
            }

            try {
                await importData(file);
                e.target.value = '';
            } catch (err) {
                alert('Erreur lors de l\'importation : ' + err.message);
                e.target.value = '';
            }
        });

        // Confirmation modal
        $('#btnConfirmYes').addEventListener('click', () => {
            closeModal('modalConfirm');
            if (confirmCallback) confirmCallback(true);
            confirmCallback = null;
        });

        $('#btnConfirmNo').addEventListener('click', () => {
            closeModal('modalConfirm');
            if (confirmCallback) confirmCallback(false);
            confirmCallback = null;
        });

        // Fermer modals en cliquant sur l'overlay
        $$('.modal-overlay').forEach(overlay => {
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) {
                    overlay.classList.remove('active');
                    // Si c'est la modal de confirmation, annuler
                    if (overlay.id === 'modalConfirm' && confirmCallback) {
                        confirmCallback(false);
                        confirmCallback = null;
                    }
                }
            });
        });
    }

    // ==================== INIT ====================
    async function init() {
        await openDB();
        renderThemeGrid();
        await loadTheme();
        await renderHomeNotifications();
        initEvents();

        // Service Worker
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('sw.js').catch(() => {});
        }
    }

    // Lancer l'app
    init();

})();
