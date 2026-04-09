/* ====================================================================
   UnbiasedAI v2 — Main Application Controller
   SPA routing, data profiling, auto-detect, tabbed analysis,
   radar chart, threshold explorer, correlations, performance panel,
   tooltips, and all glue logic.
   ==================================================================== */
(function () {
    'use strict';

    // ═══════════ STATE ═══════════
    let currentData = null;
    let currentConfig = null;
    let currentAnalysis = null;
    let mitigatedData = null;
    let mitigatedAnalysis = null;
    let datasetName = 'dataset';
    let helpMode = false;

    // ═══════════ SPA NAVIGATION ═══════════
    function switchView(viewId) {
        document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
        document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
        const view = document.getElementById('view-' + viewId);
        if (view) view.classList.add('active');
        document.querySelector(`.nav-link[data-view="${viewId}"]`)?.classList.add('active');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (viewId === 'tool' && !currentData) showStep('upload');
        if (viewId === 'history') renderHistory();
    }

    document.querySelectorAll('[data-view]').forEach(el => {
        el.addEventListener('click', e => {
            e.preventDefault();
            if (el.id === 'new-audit-btn') resetAudit();
            switchView(el.dataset.view);
        });
    });
    document.getElementById('logo-home')?.addEventListener('click', e => { e.preventDefault(); switchView('landing'); });

    // ═══════════ WIZARD ═══════════
    function showStep(stepName) {
        document.querySelectorAll('.tool-step').forEach(s => s.classList.remove('active'));
        document.querySelectorAll('.wizard-step').forEach(s => s.classList.remove('active', 'completed'));
        document.getElementById('step-' + stepName)?.classList.add('active');
        const order = ['upload', 'configure', 'analyze', 'mitigate'];
        const idx = order.indexOf(stepName);
        document.querySelectorAll('.wizard-step').forEach(ws => {
            const wi = order.indexOf(ws.dataset.step);
            if (wi < idx) ws.classList.add('completed');
            if (wi === idx) ws.classList.add('active');
        });
    }

    document.querySelectorAll('.wizard-step').forEach(ws => {
        ws.addEventListener('click', () => {
            const s = ws.dataset.step;
            if (s === 'upload') showStep('upload');
            else if (s === 'configure' && currentData) showStep('configure');
            else if (s === 'analyze' && currentAnalysis) showStep('analyze');
            else if (s === 'mitigate' && currentAnalysis) showStep('mitigate');
        });
    });

    function resetAudit() {
        currentData = currentConfig = currentAnalysis = mitigatedData = mitigatedAnalysis = null;
        datasetName = 'dataset';
        document.getElementById('upload-status').classList.add('hidden');
        document.getElementById('upload-area').classList.remove('hidden');
        document.getElementById('profiling-section').classList.add('hidden');
        document.getElementById('upload-next-btn').disabled = true;
        document.getElementById('auto-detect-banner').classList.add('hidden');
        document.querySelectorAll('.mitigation-option input[value="none"]').forEach(r => r.checked = true);
        showStep('upload');
    }

    // ═══════════ FILE UPLOAD ═══════════
    const uploadArea = document.getElementById('upload-area');
    const fileInput = document.getElementById('file-input');

    uploadArea?.addEventListener('click', () => fileInput?.click());
    uploadArea?.addEventListener('dragover', e => { e.preventDefault(); uploadArea.classList.add('dragover'); });
    uploadArea?.addEventListener('dragleave', () => uploadArea.classList.remove('dragover'));
    uploadArea?.addEventListener('drop', e => { e.preventDefault(); uploadArea.classList.remove('dragover'); if (e.dataTransfer?.files[0]) handleFile(e.dataTransfer.files[0]); });
    fileInput?.addEventListener('change', () => { if (fileInput.files[0]) handleFile(fileInput.files[0]); });

    function handleFile(file) {
        if (!file.name.endsWith('.csv')) return showToast('Please upload a CSV file.', 'error');
        datasetName = file.name.replace('.csv', '');
        const reader = new FileReader();
        reader.onload = e => {
            try { loadData(BiasEngine.parseCSV(e.target.result)); }
            catch (err) { showToast('Parse error: ' + err.message, 'error'); }
        };
        reader.readAsText(file);
    }

    function loadData(parsed, defaults = null) {
        currentData = parsed;
        document.getElementById('upload-area').classList.add('hidden');
        document.getElementById('upload-status').classList.remove('hidden');
        document.getElementById('file-name').textContent = datasetName;
        document.getElementById('file-meta').textContent = `${parsed.rows.length.toLocaleString()} rows × ${parsed.headers.length} cols`;
        document.getElementById('upload-next-btn').disabled = false;

        // Profile
        renderProfile(parsed);

        // Auto-detect or use provided defaults
        const detected = defaults || BiasEngine.autoDetectColumns(parsed);
        populateConfigDropdowns(parsed.headers);
        renderDataPreview(parsed);

        // Apply detected values
        setTimeout(() => {
            applyDetected(detected);
        }, 100);

        showToast(`Loaded ${parsed.rows.length.toLocaleString()} rows!`, 'success');
    }

    function applyDetected(det) {
        setVal('col-outcome', det.outcome);
        setVal('col-prediction', det.prediction);
        setVal('col-sensitive', det.sensitive);
        handleSensitiveChange();
        setTimeout(() => {
            setVal('col-privileged', det.privileged);
            handleOutcomeChange();
            setTimeout(() => {
                setVal('col-favorable', det.favorable);
                validateConfig();
                // Show auto-detect banner
                const filled = [det.outcome, det.prediction, det.sensitive, det.privileged, det.favorable].filter(Boolean).length;
                if (filled > 0) {
                    document.getElementById('auto-detect-banner').classList.remove('hidden');
                    document.getElementById('detect-count').textContent = filled + '/5';
                    // Mark auto-filled selects
                    ['col-outcome', 'col-prediction', 'col-sensitive', 'col-privileged', 'col-favorable'].forEach(id => {
                        const sel = document.getElementById(id);
                        if (sel && sel.value) sel.classList.add('auto-filled');
                        else sel?.classList.remove('auto-filled');
                    });
                }
            }, 60);
        }, 60);
    }

    function setVal(id, value) {
        const sel = document.getElementById(id);
        if (!sel || !value) return;
        for (let i = 0; i < sel.options.length; i++) {
            if (sel.options[i].value === value) { sel.selectedIndex = i; return; }
        }
    }

    document.getElementById('remove-file-btn')?.addEventListener('click', resetAudit);
    document.getElementById('upload-next-btn')?.addEventListener('click', () => { if (currentData) showStep('configure'); });

    // Sample datasets
    document.querySelectorAll('.sample-card').forEach(card => {
        card.addEventListener('click', () => {
            const ds = SampleDatasets.get(card.dataset.sample);
            if (ds) { datasetName = ds.name; loadData({ headers: ds.headers, rows: ds.rows.map(r => r.map(String)) }, ds.defaults); }
        });
    });
    document.getElementById('hero-sample-btn')?.addEventListener('click', () => {
        switchView('tool');
        setTimeout(() => {
            const ds = SampleDatasets.get('lending');
            if (ds) { datasetName = ds.name; loadData({ headers: ds.headers, rows: ds.rows.map(r => r.map(String)) }, ds.defaults); }
        }, 200);
    });

    // ═══════════ DATA PROFILING ═══════════
    function renderProfile(parsed) {
        const profile = BiasEngine.profileData(parsed);
        const section = document.getElementById('profiling-section');
        section.classList.remove('hidden');

        document.getElementById('profile-stats').innerHTML = [
            { val: profile.totalRows.toLocaleString(), label: 'Rows' },
            { val: profile.totalCols, label: 'Columns' },
            { val: profile.columns.filter(c => c.type === 'numeric').length, label: 'Numeric' },
            { val: profile.columns.filter(c => c.type === 'categorical').length, label: 'Categorical' },
            { val: profile.columns.filter(c => c.type === 'binary').length, label: 'Binary' },
            { val: profile.totalMissing.toLocaleString(), label: 'Missing Values' },
        ].map(s => `<div class="profile-stat"><span class="ps-val">${s.val}</span><span class="ps-label">${s.label}</span></div>`).join('');

        document.getElementById('profile-columns').innerHTML = profile.columns.map(c => {
            const fillPct = (1 - c.missingPct) * 100;
            const infoText = c.type === 'numeric'
                ? `Range: ${c.stats.min?.toFixed?.(1) ?? '?'} – ${c.stats.max?.toFixed?.(1) ?? '?'} · Mean: ${c.stats.mean?.toFixed?.(1) ?? '?'}`
                : `${c.unique} unique values`;
            return `<div class="profile-col">
                <div class="pc-name"><span>${c.name}</span><span class="pc-type ${c.type}">${c.type}</span></div>
                <div class="pc-bar"><div class="pc-bar-fill" style="width:${fillPct}%"></div></div>
                <div class="pc-info">${infoText} · ${c.missing} missing</div>
            </div>`;
        }).join('');
    }

    // ═══════════ CONFIGURE ═══════════
    function populateConfigDropdowns(headers) {
        ['col-outcome', 'col-prediction', 'col-sensitive'].forEach(id => {
            const sel = document.getElementById(id);
            sel.innerHTML = '<option value="">— Select —</option>' + headers.map(h => `<option value="${h}">${h}</option>`).join('');
        });
        document.getElementById('col-privileged').innerHTML = '<option value="">— Select sensitive first —</option>';
        document.getElementById('col-favorable').innerHTML = '<option value="">— Select outcome first —</option>';
        document.getElementById('preview-meta').textContent = `${currentData.rows.length.toLocaleString()} rows × ${headers.length} cols`;
    }

    function renderDataPreview(parsed) {
        const table = document.getElementById('data-table');
        table.querySelector('thead').innerHTML = '<tr>' + parsed.headers.map(h => `<th>${h}</th>`).join('') + '</tr>';
        renderTableBody(parsed.rows.slice(0, 100));
    }

    function renderTableBody(rows) {
        document.getElementById('data-table').querySelector('tbody').innerHTML =
            rows.map(row => '<tr>' + row.map(v => `<td>${esc(String(v))}</td>`).join('') + '</tr>').join('');
    }

    function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

    // Table search
    document.getElementById('table-search')?.addEventListener('input', e => {
        const q = e.target.value.toLowerCase();
        if (!currentData) return;
        const filtered = q ? currentData.rows.filter(r => r.some(v => String(v).toLowerCase().includes(q))).slice(0, 100) : currentData.rows.slice(0, 100);
        renderTableBody(filtered);
    });

    document.getElementById('col-sensitive')?.addEventListener('change', handleSensitiveChange);
    function handleSensitiveChange() {
        const col = document.getElementById('col-sensitive').value;
        const sel = document.getElementById('col-privileged');
        sel.innerHTML = '<option value="">— Select —</option>';
        if (col && currentData) {
            const idx = currentData.headers.indexOf(col);
            const vals = BiasEngine.uniqueValues(currentData.rows, idx);
            const counts = {};
            currentData.rows.forEach(r => { counts[r[idx]] = (counts[r[idx]] || 0) + 1; });
            vals.forEach(v => {
                const opt = document.createElement('option');
                opt.value = v; opt.textContent = `${v} (${(counts[v]||0).toLocaleString()})`;
                sel.appendChild(opt);
            });
        }
        validateConfig();
    }

    document.getElementById('col-outcome')?.addEventListener('change', handleOutcomeChange);
    function handleOutcomeChange() {
        const col = document.getElementById('col-outcome').value;
        const sel = document.getElementById('col-favorable');
        sel.innerHTML = '<option value="">— Select —</option>';
        if (col && currentData) {
            const idx = currentData.headers.indexOf(col);
            const vals = BiasEngine.uniqueValues(currentData.rows, idx);
            const counts = {};
            currentData.rows.forEach(r => { counts[r[idx]] = (counts[r[idx]] || 0) + 1; });
            vals.forEach(v => {
                const opt = document.createElement('option');
                opt.value = v; opt.textContent = `${v} (${(counts[v]||0).toLocaleString()})`;
                sel.appendChild(opt);
            });
        }
        validateConfig();
    }

    ['col-outcome', 'col-prediction', 'col-sensitive', 'col-privileged', 'col-favorable'].forEach(id => {
        document.getElementById(id)?.addEventListener('change', () => {
            document.getElementById(id)?.classList.remove('auto-filled');
            validateConfig();
        });
    });

    function validateConfig() {
        const o = document.getElementById('col-outcome').value, p = document.getElementById('col-prediction').value,
            s = document.getElementById('col-sensitive').value, pr = document.getElementById('col-privileged').value,
            f = document.getElementById('col-favorable').value;
        const valid = o && p && s && pr && f;
        document.getElementById('run-analysis-btn').disabled = !valid;
        if (valid) currentConfig = { outcome: o, prediction: p, sensitive: s, privileged: pr, favorable: f };
    }

    document.getElementById('config-back-btn')?.addEventListener('click', () => showStep('upload'));

    // ═══════════ ANALYSIS ═══════════
    document.getElementById('run-analysis-btn')?.addEventListener('click', () => {
        if (!currentData || !currentConfig) return;
        showStep('analyze');
        const loader = document.getElementById('loading-overlay');
        loader.classList.remove('hidden');
        setTimeout(() => {
            try {
                currentAnalysis = BiasEngine.analyze(currentData, currentConfig);
                loader.classList.add('hidden');
                renderAnalysis(currentAnalysis);
            } catch (err) { showToast('Error: ' + err.message, 'error'); showStep('configure'); loader.classList.add('hidden'); }
        }, 400);
    });

    // Analysis Tabs
    document.querySelectorAll('.atab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.atab').forEach(t => t.classList.remove('active'));
            document.querySelectorAll('.atab-content').forEach(c => c.classList.remove('active'));
            tab.classList.add('active');
            document.getElementById('tab-' + tab.dataset.tab)?.classList.add('active');
        });
    });

    function renderAnalysis(result) {
        // Verdict
        const s = result.fairnessScore;
        const vb = document.getElementById('verdict-bar');
        if (s >= 70) { vb.className = 'verdict-bar verdict-good'; document.getElementById('verdict-emoji').textContent = '✅'; document.getElementById('verdict-title').textContent = 'Model Passes Fairness Audit'; document.getElementById('verdict-desc').textContent = 'Most metrics within thresholds.'; }
        else if (s >= 40) { vb.className = 'verdict-bar verdict-warn'; document.getElementById('verdict-emoji').textContent = '⚠️'; document.getElementById('verdict-title').textContent = 'Moderate Bias Detected'; document.getElementById('verdict-desc').textContent = 'Several metrics outside bounds — mitigation recommended.'; }
        else { vb.className = 'verdict-bar verdict-bad'; document.getElementById('verdict-emoji').textContent = '🚨'; document.getElementById('verdict-title').textContent = 'Significant Bias Detected'; document.getElementById('verdict-desc').textContent = 'Critical fairness violations — do not deploy without mitigation.'; }
        document.getElementById('overall-score').textContent = s + '/100';
        document.getElementById('analyze-subtitle').textContent = `"${datasetName}" — ${result.dataSize.rows.toLocaleString()} rows · Sensitive: ${currentConfig.sensitive}`;

        renderMetrics(result);
        renderRadar(result);
        renderGroups(result);
        renderPerformance(result);
        renderCorrelations();
        initThresholdExplorer();

        // Reset to metrics tab
        document.querySelectorAll('.atab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.atab-content').forEach(c => c.classList.remove('active'));
        document.querySelector('.atab[data-tab="metrics"]')?.classList.add('active');
        document.getElementById('tab-metrics')?.classList.add('active');
    }

    function renderMetrics(result) {
        const grid = document.getElementById('metrics-results-grid');
        grid.innerHTML = '';
        for (const [key, m] of Object.entries(result.metrics)) {
            const val = key === 'di' ? m.value.toFixed(4) : (m.value >= 0 ? '+' : '') + m.value.toFixed(4);
            const thresh = Array.isArray(m.threshold) ? `Fair: ${m.threshold[0]}–${m.threshold[1]}` : `Threshold: ±${m.threshold}`;
            grid.innerHTML += `<div class="metric-result-card ${m.fair ? 'fair' : 'unfair'}">
                <div class="mrc-header"><span class="mrc-status ${m.fair ? 'pass' : 'fail'}">${m.fair ? 'PASS' : 'FAIL'}</span></div>
                <span class="mrc-value">${val}</span><span class="mrc-name">${m.name}</span>
                <span class="mrc-desc">${m.desc}</span><span class="mrc-thresh">${thresh}</span>
            </div>`;
        }
    }

    // ── Radar Chart ──────────────────────────────────────────────────
    function renderRadar(result) {
        const canvas = document.getElementById('chart-radar');
        if (!canvas) return;
        const c = canvas.getContext('2d');
        const container = canvas.parentElement;
        setupCanvas(canvas, container);
        const w = container.clientWidth, h = container.clientHeight;
        c.clearRect(0, 0, w, h);

        const metrics = Object.entries(result.metrics);
        const n = metrics.length;
        const cx = w / 2, cy = h / 2 + 5;
        const radius = Math.min(cx, cy) - 40;
        const angleStep = (Math.PI * 2) / n;

        // Draw rings
        for (let ring = 1; ring <= 4; ring++) {
            const r = radius * (ring / 4);
            c.strokeStyle = 'rgba(255,255,255,0.05)';
            c.lineWidth = 1;
            c.beginPath();
            for (let i = 0; i <= n; i++) {
                const a = -Math.PI / 2 + angleStep * i;
                const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
                i === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
            }
            c.closePath(); c.stroke();
        }

        // Axes + labels
        metrics.forEach(([key, m], i) => {
            const a = -Math.PI / 2 + angleStep * i;
            const ex = cx + Math.cos(a) * radius, ey = cy + Math.sin(a) * radius;
            c.strokeStyle = 'rgba(255,255,255,0.08)'; c.beginPath(); c.moveTo(cx, cy); c.lineTo(ex, ey); c.stroke();
            const lx = cx + Math.cos(a) * (radius + 18), ly = cy + Math.sin(a) * (radius + 18);
            c.fillStyle = 'rgba(255,255,255,0.5)'; c.font = '10px Inter'; c.textAlign = 'center'; c.textBaseline = 'middle';
            c.fillText(key.toUpperCase(), lx, ly);
        });

        // Fairness polygon (how close each metric is to the fair threshold)
        const normalize = (key, m) => {
            if (key === 'di') return 1 - Math.min(Math.abs(m.value - 1) / 0.5, 1);
            if (key === 'theil') return 1 - Math.min(m.value / 0.3, 1);
            return 1 - Math.min(Math.abs(m.value) / 0.3, 1);
        };

        c.beginPath();
        metrics.forEach(([key, m], i) => {
            const val = normalize(key, m);
            const a = -Math.PI / 2 + angleStep * i;
            const x = cx + Math.cos(a) * radius * val, y = cy + Math.sin(a) * radius * val;
            i === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
        });
        c.closePath();
        c.fillStyle = 'rgba(99, 102, 241, 0.15)'; c.fill();
        c.strokeStyle = 'rgba(99, 102, 241, 0.7)'; c.lineWidth = 2; c.stroke();

        // Dots
        metrics.forEach(([key, m], i) => {
            const val = normalize(key, m);
            const a = -Math.PI / 2 + angleStep * i;
            const x = cx + Math.cos(a) * radius * val, y = cy + Math.sin(a) * radius * val;
            c.fillStyle = m.fair ? '#22c55e' : '#ef4444';
            c.beginPath(); c.arc(x, y, 4, 0, Math.PI * 2); c.fill();
        });
    }

    // ── Groups Tab ───────────────────────────────────────────────────
    function renderGroups(result) {
        const grid = document.getElementById('breakdown-grid');
        grid.innerHTML = '';
        for (const [, g] of Object.entries(result.groupStats)) {
            grid.innerHTML += `<div class="breakdown-card ${g.isPrivileged ? 'privileged' : ''}">
                <div class="bc-header"><span class="bc-label">${g.label}</span>${g.isPrivileged ? '<span class="bc-badge">Privileged</span>' : ''}</div>
                <div class="bc-stats">
                    <div class="bc-stat"><span class="bc-val">${g.total}</span><span class="bc-key">Samples</span></div>
                    <div class="bc-stat"><span class="bc-val">${(g.baseRate * 100).toFixed(1)}%</span><span class="bc-key">Base Rate</span></div>
                    <div class="bc-stat"><span class="bc-val">${(g.selRate * 100).toFixed(1)}%</span><span class="bc-key">Sel. Rate</span></div>
                    <div class="bc-stat"><span class="bc-val">${(g.tpr * 100).toFixed(1)}%</span><span class="bc-key">TPR</span></div>
                    <div class="bc-stat"><span class="bc-val">${(g.fpr * 100).toFixed(1)}%</span><span class="bc-key">FPR</span></div>
                    <div class="bc-stat"><span class="bc-val">${(g.accuracy * 100).toFixed(1)}%</span><span class="bc-key">Accuracy</span></div>
                </div>
                <div class="bc-confusion"><span class="bc-cm">TP:${g.tp}</span><span class="bc-cm">FP:${g.fp}</span><span class="bc-cm">FN:${g.fn}</span><span class="bc-cm">TN:${g.tn}</span></div>
            </div>`;
        }
        drawDistributionChart(result);
        drawConfusionChart(result);
    }

    // ── Performance Tab ──────────────────────────────────────────────
    function renderPerformance(result) {
        const p = result.performance;
        document.getElementById('perf-grid').innerHTML = [
            { v: (p.accuracy * 100).toFixed(1) + '%', k: 'Accuracy' },
            { v: (p.precision * 100).toFixed(1) + '%', k: 'Precision' },
            { v: (p.recall * 100).toFixed(1) + '%', k: 'Recall' },
            { v: (p.f1 * 100).toFixed(1) + '%', k: 'F1 Score' },
            { v: (p.fpr * 100).toFixed(1) + '%', k: 'False Pos Rate' },
            { v: p.totalPositive.toLocaleString(), k: 'True Positives' },
            { v: p.totalNegative.toLocaleString(), k: 'True Negatives' },
            { v: p.predictedPositive.toLocaleString(), k: 'Predicted Pos' },
        ].map(s => `<div class="perf-card"><span class="pv">${s.v}</span><span class="pk">${s.k}</span></div>`).join('');
        drawPerformanceChart(result);
    }

    function drawPerformanceChart(result) {
        const canvas = document.getElementById('chart-perf');
        if (!canvas) return;
        const c = canvas.getContext('2d');
        const container = canvas.parentElement;
        setupCanvas(canvas, container);
        const w = container.clientWidth, h = container.clientHeight;
        c.clearRect(0, 0, w, h);

        const groups = Object.values(result.groupStats);
        const colors = ['#6366f1', '#ec4899', '#14b8a6', '#f59e0b', '#06b6d4', '#a855f7'];
        const pad = { t: 35, r: 20, b: 45, l: 50 };
        const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
        const barMetrics = ['accuracy', 'tpr', 'ppv', 'f1'];
        const barLabels = ['Accuracy', 'TPR', 'Precision', 'F1'];
        const groupW = cw / barMetrics.length;
        const barW = Math.min(groupW / (groups.length + 1), 28);

        // Grid
        c.strokeStyle = 'rgba(255,255,255,.04)'; c.lineWidth = 1;
        for (let i = 0; i <= 5; i++) { const y = pad.t + (ch / 5) * i; c.beginPath(); c.moveTo(pad.l, y); c.lineTo(w - pad.r, y); c.stroke(); }
        c.fillStyle = 'rgba(255,255,255,.3)'; c.font = '10px Inter'; c.textAlign = 'right';
        for (let i = 0; i <= 5; i++) { const y = pad.t + (ch / 5) * i; c.fillText(((5 - i) * 20) + '%', pad.l - 6, y + 3); }

        barMetrics.forEach((metric, mi) => {
            const gx = pad.l + groupW * mi;
            groups.forEach((g, gi) => {
                const val = g[metric];
                const bh = ch * val;
                const x = gx + (groupW - barW * groups.length) / 2 + barW * gi;
                c.fillStyle = colors[gi % colors.length] + 'aa';
                roundedRect(c, x, pad.t + ch - bh, barW - 2, bh, 3);
            });
            c.fillStyle = 'rgba(255,255,255,.4)'; c.font = '10px Inter'; c.textAlign = 'center';
            c.fillText(barLabels[mi], gx + groupW / 2, h - pad.b + 16);
        });

        // Legend
        groups.forEach((g, gi) => {
            const lx = pad.l + gi * 80;
            c.fillStyle = colors[gi % colors.length]; c.fillRect(lx, 8, 10, 10);
            c.fillStyle = 'rgba(255,255,255,.5)'; c.font = '10px Inter'; c.textAlign = 'left';
            c.fillText(g.label, lx + 14, 17);
        });
    }

    // ── Threshold Explorer ───────────────────────────────────────────
    function initThresholdExplorer() {
        const slider = document.getElementById('threshold-slider');
        const valEl = document.getElementById('threshold-val');
        if (!slider) return;

        function update() {
            const t = parseInt(slider.value);
            valEl.textContent = t + '%';
            try {
                const simResult = BiasEngine.simulateThreshold(currentData, currentConfig, t);
                const grid = document.getElementById('explorer-grid');
                grid.innerHTML = [
                    { v: simResult.fairnessScore + '/100', k: 'Fairness Score', color: simResult.fairnessScore >= 70 ? 'var(--accent-green)' : simResult.fairnessScore >= 40 ? 'var(--accent-amber)' : 'var(--accent-red)' },
                    { v: (simResult.performance.accuracy * 100).toFixed(1) + '%', k: 'Accuracy', color: 'var(--accent-cyan)' },
                    { v: simResult.metrics.spd.value.toFixed(3), k: 'SPD', color: simResult.metrics.spd.fair ? 'var(--accent-green)' : 'var(--accent-red)' },
                    { v: simResult.metrics.di.value.toFixed(3), k: 'Disp. Impact', color: simResult.metrics.di.fair ? 'var(--accent-green)' : 'var(--accent-red)' },
                    { v: simResult.metrics.eod.value.toFixed(3), k: 'Equal Opp.', color: simResult.metrics.eod.fair ? 'var(--accent-green)' : 'var(--accent-red)' },
                    { v: (simResult.performance.f1 * 100).toFixed(1) + '%', k: 'F1 Score', color: 'var(--accent-cyan)' },
                ].map(s => `<div class="explorer-card"><span class="ev" style="color:${s.color}">${s.v}</span><span class="ek">${s.k}</span></div>`).join('');
            } catch (e) { /* ignore simulation errors */ }
        }

        slider.addEventListener('input', update);
        update();
        drawThresholdCurve();
    }

    function drawThresholdCurve() {
        const canvas = document.getElementById('chart-threshold');
        if (!canvas || !currentData || !currentConfig) return;
        const c = canvas.getContext('2d');
        const container = canvas.parentElement;
        setupCanvas(canvas, container);
        const w = container.clientWidth, h = container.clientHeight;
        c.clearRect(0, 0, w, h);

        const pad = { t: 35, r: 20, b: 45, l: 50 };
        const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
        const thresholds = [10, 20, 30, 40, 50, 60, 70, 80, 90];
        const fairnessPoints = [], accPoints = [];

        for (const t of thresholds) {
            try {
                const r = BiasEngine.simulateThreshold(currentData, currentConfig, t);
                fairnessPoints.push({ x: t, y: r.fairnessScore / 100 });
                accPoints.push({ x: t, y: r.performance.accuracy });
            } catch (e) { fairnessPoints.push({ x: t, y: 0 }); accPoints.push({ x: t, y: 0 }); }
        }

        // Grid
        c.strokeStyle = 'rgba(255,255,255,.04)';
        for (let i = 0; i <= 5; i++) { const y = pad.t + (ch / 5) * i; c.beginPath(); c.moveTo(pad.l, y); c.lineTo(w - pad.r, y); c.stroke(); }
        c.fillStyle = 'rgba(255,255,255,.3)'; c.font = '10px Inter'; c.textAlign = 'right';
        for (let i = 0; i <= 5; i++) { const y = pad.t + (ch / 5) * i; c.fillText(((5 - i) * 20) + '%', pad.l - 6, y + 3); }
        c.textAlign = 'center';
        thresholds.forEach(t => { const x = pad.l + ((t - 10) / 80) * cw; c.fillText(t + '%', x, h - pad.b + 16); });

        function drawLine(points, color) {
            c.beginPath(); c.strokeStyle = color; c.lineWidth = 2.5; c.lineJoin = 'round';
            points.forEach((p, i) => {
                const x = pad.l + ((p.x - 10) / 80) * cw, y = pad.t + ch - ch * p.y;
                i === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
            });
            c.stroke();
            points.forEach(p => {
                const x = pad.l + ((p.x - 10) / 80) * cw, y = pad.t + ch - ch * p.y;
                c.fillStyle = color; c.beginPath(); c.arc(x, y, 3, 0, Math.PI * 2); c.fill();
            });
        }

        drawLine(fairnessPoints, '#a855f7');
        drawLine(accPoints, '#06b6d4');

        // Legend
        c.fillStyle = '#a855f7'; c.fillRect(pad.l, 8, 10, 10);
        c.fillStyle = 'rgba(255,255,255,.5)'; c.font = '10px Inter'; c.textAlign = 'left'; c.fillText('Fairness', pad.l + 14, 17);
        c.fillStyle = '#06b6d4'; c.fillRect(pad.l + 80, 8, 10, 10);
        c.fillStyle = 'rgba(255,255,255,.5)'; c.fillText('Accuracy', pad.l + 94, 17);
        c.fillStyle = 'rgba(255,255,255,.3)'; c.font = '600 11px Inter';
        c.fillText('Threshold →', w - pad.r - 40, h - pad.b + 30);
    }

    // ── Correlations Tab ─────────────────────────────────────────────
    function renderCorrelations() {
        if (!currentData || !currentConfig) return;
        const corrs = BiasEngine.computeCorrelations(currentData, currentConfig.sensitive);
        const grid = document.getElementById('correlation-grid');
        grid.innerHTML = corrs.slice(0, 12).map(c => {
            const pct = (c.correlation * 100).toFixed(0);
            const color = c.risk === 'high' ? 'var(--accent-red)' : c.risk === 'medium' ? 'var(--accent-amber)' : 'var(--accent-green)';
            return `<div class="corr-card">
                <div class="cc-header"><span class="cc-name">${c.column}</span><span class="cc-val ${c.risk}">${pct}%</span></div>
                <div class="cc-bar"><div class="cc-bar-fill" style="width:${pct}%;background:${color}"></div></div>
                <div class="cc-risk">${c.isProxy ? '⚠️ Potential proxy variable' : c.risk === 'medium' ? '🔍 Moderate correlation' : '✅ Low correlation'}</div>
            </div>`;
        }).join('') || '<div class="empty-state">No other columns to analyze.</div>';
    }

    // ── Chart Helpers ────────────────────────────────────────────────
    function setupCanvas(canvas, container) {
        const dpr = window.devicePixelRatio || 1;
        const w = container.clientWidth, h = container.clientHeight;
        canvas.width = w * dpr; canvas.height = h * dpr;
        canvas.getContext('2d').scale(dpr, dpr);
        canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    }

    function roundedRect(ctx, x, y, w, h, r) {
        if (h <= 0) return;
        r = Math.min(r, w / 2, h / 2); if (r < 0) r = 0;
        ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath(); ctx.fill();
    }

    function drawDistributionChart(result) {
        const canvas = document.getElementById('chart-distribution');
        if (!canvas) return;
        const c = canvas.getContext('2d');
        const container = canvas.parentElement;
        setupCanvas(canvas, container);
        const w = container.clientWidth, h = container.clientHeight;
        c.clearRect(0, 0, w, h);

        const groups = Object.values(result.groupStats);
        const colors = ['#6366f1', '#ec4899', '#14b8a6', '#f59e0b', '#06b6d4', '#a855f7'];
        const pad = { t: 35, r: 20, b: 45, l: 50 };
        const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
        const gw = cw / groups.length;
        const barW = Math.min(gw * 0.3, 36);

        c.strokeStyle = 'rgba(255,255,255,.04)';
        for (let i = 0; i <= 5; i++) { const y = pad.t + (ch / 5) * i; c.beginPath(); c.moveTo(pad.l, y); c.lineTo(w - pad.r, y); c.stroke(); }
        c.fillStyle = 'rgba(255,255,255,.3)'; c.font = '10px Inter'; c.textAlign = 'right';
        for (let i = 0; i <= 5; i++) { c.fillText(((5 - i) * 20) + '%', pad.l - 6, pad.t + (ch / 5) * i + 3); }

        groups.forEach((g, i) => {
            const cx = pad.l + gw * i + gw / 2;
            const bh = ch * g.baseRate;
            c.fillStyle = colors[i % colors.length] + 'cc';
            roundedRect(c, cx - barW - 1, pad.t + ch - bh, barW, bh, 4);
            const sh = ch * g.selRate;
            c.fillStyle = colors[i % colors.length] + '66';
            roundedRect(c, cx + 1, pad.t + ch - sh, barW, sh, 4);
            c.fillStyle = 'rgba(255,255,255,.45)'; c.font = '10px Inter'; c.textAlign = 'center';
            c.fillText(g.label, cx, h - pad.b + 14);
            if (g.isPrivileged) { c.fillStyle = 'rgba(99,102,241,.6)'; c.fillText('(priv)', cx, h - pad.b + 26); }
        });

        c.fillStyle = colors[0] + 'cc'; c.fillRect(w - 180, 8, 10, 10);
        c.fillStyle = 'rgba(255,255,255,.5)'; c.font = '10px Inter'; c.textAlign = 'left'; c.fillText('Base Rate', w - 166, 17);
        c.fillStyle = colors[0] + '66'; c.fillRect(w - 95, 8, 10, 10);
        c.fillStyle = 'rgba(255,255,255,.5)'; c.fillText('Sel. Rate', w - 81, 17);
    }

    function drawConfusionChart(result) {
        const canvas = document.getElementById('chart-confusion');
        if (!canvas) return;
        const c = canvas.getContext('2d');
        const container = canvas.parentElement;
        setupCanvas(canvas, container);
        const w = container.clientWidth, h = container.clientHeight;
        c.clearRect(0, 0, w, h);

        function drawMatrix(data, label, ox, oy, size) {
            const half = size / 2;
            const cells = [
                { v: data.tp, l: 'TP', r: 0, cl: 0, color: '#22c55e' },
                { v: data.fp, l: 'FP', r: 0, cl: 1, color: '#ef4444' },
                { v: data.fn, l: 'FN', r: 1, cl: 0, color: '#f59e0b' },
                { v: data.tn, l: 'TN', r: 1, cl: 1, color: '#06b6d4' }
            ];
            const max = Math.max(...cells.map(c => c.v), 1);
            c.fillStyle = 'rgba(255,255,255,.6)'; c.font = '600 11px Inter'; c.textAlign = 'center'; c.fillText(label, ox + size / 2, oy - 6);
            cells.forEach(cell => {
                const x = ox + cell.cl * half + 2, y = oy + cell.r * half + 2, cw = half - 4, ch = half - 4;
                c.fillStyle = cell.color + Math.round((cell.v / max) * 60 + 20).toString(16).padStart(2, '0');
                roundedRect(c, x, y, cw, ch, 5);
                c.fillStyle = cell.color; c.font = '700 14px JetBrains Mono'; c.textAlign = 'center'; c.fillText(cell.v, x + cw / 2, y + ch / 2 - 2);
                c.fillStyle = 'rgba(255,255,255,.35)'; c.font = '9px Inter'; c.fillText(cell.l, x + cw / 2, y + ch / 2 + 12);
            });
        }

        const matSize = Math.min((w - 50) / 2, h - 40);
        drawMatrix(result.priv, 'Privileged', 20, 25, matSize);
        drawMatrix(result.unpriv, 'Unprivileged', 25 + matSize + 10, 25, matSize);
    }

    // ═══════════ MITIGATION ═══════════
    document.getElementById('analyze-back-btn')?.addEventListener('click', () => showStep('configure'));
    document.getElementById('goto-mitigate-btn')?.addEventListener('click', () => showStep('mitigate'));
    document.getElementById('mitigate-back-btn')?.addEventListener('click', () => showStep('analyze'));

    document.getElementById('apply-mitigation-btn')?.addEventListener('click', () => {
        const method = document.querySelector('input[name="mitigation"]:checked')?.value;
        if (!method || !currentData || !currentConfig) return;
        if (method === 'none') {
            mitigatedData = null; mitigatedAnalysis = null;
            document.getElementById('comparison-body').innerHTML = '<tr><td colspan="4" class="empty-state">No mitigation applied.</td></tr>';
            clearCanvas('chart-mitigated');
            showToast('Baseline — no mitigation.', 'info'); return;
        }
        try {
            mitigatedData = BiasEngine.applyMitigation(method, currentData, currentConfig);
            mitigatedAnalysis = BiasEngine.analyze(mitigatedData, currentConfig);
            renderComparison(currentAnalysis, mitigatedAnalysis);
            drawMitigatedChart(currentAnalysis, mitigatedAnalysis);
            showToast('Mitigation applied!', 'success');
        } catch (err) { showToast('Error: ' + err.message, 'error'); }
    });

    function renderComparison(before, after) {
        const tbody = document.getElementById('comparison-body');
        tbody.innerHTML = '';
        for (const key of Object.keys(before.metrics)) {
            const bm = before.metrics[key], am = after.metrics[key];
            const change = am.value - bm.value;
            const better = key === 'di' ? Math.abs(am.value - 1) < Math.abs(bm.value - 1) : Math.abs(am.value) < Math.abs(bm.value);
            tbody.innerHTML += `<tr><td><strong>${bm.name}</strong><span class="comparison-status">${am.fair ? '✅ Pass' : '❌ Fail'}</span></td>
                <td class="mono">${bm.value.toFixed(4)}</td><td class="mono">${am.value.toFixed(4)}</td>
                <td class="mono ${better ? 'val-good' : 'val-bad'}">${change >= 0 ? '+' : ''}${change.toFixed(4)}</td></tr>`;
        }
        tbody.innerHTML += `<tr class="total-row"><td><strong>Fairness Score</strong></td><td class="mono">${before.fairnessScore}/100</td>
            <td class="mono">${after.fairnessScore}/100</td>
            <td class="mono ${after.fairnessScore > before.fairnessScore ? 'val-good' : 'val-bad'}">${after.fairnessScore > before.fairnessScore ? '+' : ''}${after.fairnessScore - before.fairnessScore}</td></tr>`;
    }

    function drawMitigatedChart(before, after) {
        const canvas = document.getElementById('chart-mitigated');
        if (!canvas) return;
        const c = canvas.getContext('2d');
        const container = canvas.parentElement;
        setupCanvas(canvas, container);
        const w = container.clientWidth, h = container.clientHeight;
        c.clearRect(0, 0, w, h);

        const keys = Object.keys(before.metrics);
        const pad = { t: 35, r: 20, b: 45, l: 50 };
        const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
        let maxVal = 0.3;
        keys.forEach(k => { maxVal = Math.max(maxVal, Math.abs(before.metrics[k].value), Math.abs(after.metrics[k].value)); });
        const zeroY = pad.t + ch / 2;
        c.strokeStyle = 'rgba(255,255,255,.1)'; c.lineWidth = 1; c.beginPath(); c.moveTo(pad.l, zeroY); c.lineTo(w - pad.r, zeroY); c.stroke();

        const gw = cw / keys.length;
        const barW = Math.min(gw * 0.3, 24);
        keys.forEach((k, i) => {
            const cx = pad.l + gw * i + gw / 2;
            const bv = k === 'di' ? before.metrics[k].value - 1 : before.metrics[k].value;
            const av = k === 'di' ? after.metrics[k].value - 1 : after.metrics[k].value;
            const bh = (bv / maxVal) * (ch / 2);
            c.fillStyle = '#6366f1aa';
            if (bh >= 0) roundedRect(c, cx - barW - 1, zeroY - bh, barW, Math.abs(bh), 3);
            else roundedRect(c, cx - barW - 1, zeroY, barW, Math.abs(bh), 3);
            const ah = (av / maxVal) * (ch / 2);
            c.fillStyle = '#22c55eaa';
            if (ah >= 0) roundedRect(c, cx + 1, zeroY - ah, barW, Math.abs(ah), 3);
            else roundedRect(c, cx + 1, zeroY, barW, Math.abs(ah), 3);
            c.fillStyle = 'rgba(255,255,255,.4)'; c.font = '9px Inter'; c.textAlign = 'center';
            c.fillText(k.toUpperCase(), cx, h - pad.b + 14);
        });

        c.fillStyle = '#6366f1aa'; c.fillRect(w-150,8,10,10); c.fillStyle='rgba(255,255,255,.5)'; c.font='10px Inter'; c.textAlign='left'; c.fillText('Before',w-136,17);
        c.fillStyle = '#22c55eaa'; c.fillRect(w-80,8,10,10); c.fillStyle='rgba(255,255,255,.5)'; c.fillText('After',w-66,17);
    }

    function clearCanvas(id) { const c = document.getElementById(id); if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height); }

    // ═══════════ EXPORTS ═══════════
    document.getElementById('download-report-btn')?.addEventListener('click', () => {
        if (!currentAnalysis) return;
        download(BiasEngine.generateReport(currentAnalysis, mitigatedAnalysis, currentConfig, datasetName), `audit_${datasetName}_${Date.now()}.html`, 'text/html');
        showToast('Report downloaded!', 'success');
    });
    document.getElementById('download-csv-btn')?.addEventListener('click', () => {
        if (!currentAnalysis) return;
        download(BiasEngine.generateMetricsCSV(currentAnalysis), `metrics_${datasetName}_${Date.now()}.csv`, 'text/csv');
        showToast('Metrics CSV exported!', 'success');
    });
    document.getElementById('download-mitigated-btn')?.addEventListener('click', () => {
        if (!mitigatedData) return showToast('Apply a mitigation strategy first.', 'error');
        download(BiasEngine.dataToCSV(mitigatedData), `mitigated_${datasetName}_${Date.now()}.csv`, 'text/csv');
        showToast('Mitigated dataset exported!', 'success');
    });

    function download(content, filename, mime) {
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
        URL.revokeObjectURL(url);
    }

    // ═══════════ HISTORY ═══════════
    document.getElementById('save-history-btn')?.addEventListener('click', () => {
        if (!currentAnalysis) return;
        const entry = {
            id: Date.now(), date: new Date().toISOString(), name: datasetName, config: currentConfig,
            fairnessScore: currentAnalysis.fairnessScore, performance: currentAnalysis.performance,
            metrics: {}, dataSize: currentAnalysis.dataSize, hasMitigation: !!mitigatedAnalysis,
            mitigatedScore: mitigatedAnalysis?.fairnessScore ?? null
        };
        for (const [k, m] of Object.entries(currentAnalysis.metrics)) entry.metrics[k] = { value: m.value, name: m.name, fair: m.fair };
        const history = JSON.parse(localStorage.getItem('unbiasedai_history') || '[]');
        history.unshift(entry); if (history.length > 50) history.length = 50;
        localStorage.setItem('unbiasedai_history', JSON.stringify(history));
        showToast('Saved to history!', 'success');
    });

    function renderHistory() {
        const container = document.getElementById('history-list');
        const history = JSON.parse(localStorage.getItem('unbiasedai_history') || '[]');
        if (!history.length) {
            container.innerHTML = `<div class="empty-state-large"><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5" width="64" height="64"><path d="M24 44c11.046 0 20-8.954 20-20S35.046 4 24 4 4 12.954 4 24s8.954 20 20 20z"/><path d="M24 12v12l8 4" stroke-linecap="round" stroke-linejoin="round"/></svg><h3>No saved audits</h3><p>Complete an audit and save it.</p><button class="btn btn-primary" data-view="tool" onclick="document.querySelector('[data-view=tool]').click()">Launch Tool</button></div>`;
            return;
        }
        container.innerHTML = `<div class="history-header"><span>${history.length} audit${history.length !== 1 ? 's' : ''}</span><button class="btn btn-ghost btn-sm" id="clear-history-btn">Clear All</button></div>
        <div class="history-cards">${history.map(e => `<div class="history-card">
            <span class="hc-score ${e.fairnessScore >= 70 ? 'good' : e.fairnessScore >= 40 ? 'warn' : 'bad'}">${e.fairnessScore}</span>
            <div class="hc-details"><h4>${e.name}</h4><span class="hc-meta">${new Date(e.date).toLocaleDateString()} · ${e.dataSize.rows.toLocaleString()} rows · ${e.config.sensitive}${e.performance ? ' · Acc: ' + (e.performance.accuracy * 100).toFixed(0) + '%' : ''}</span>
            <div class="hc-metrics">${Object.values(e.metrics).map(m => `<span class="hc-chip ${m.fair ? 'pass' : 'fail'}">${m.name.split(' ').map(w => w[0]).join('')}: ${m.fair ? '✓' : '✗'}</span>`).join('')}</div></div>
            ${e.hasMitigation ? `<span class="hc-chip pass" style="font-size:.75rem">Mitigated: ${e.mitigatedScore}/100</span>` : ''}
        </div>`).join('')}</div>`;
        document.getElementById('clear-history-btn')?.addEventListener('click', () => { localStorage.removeItem('unbiasedai_history'); renderHistory(); showToast('History cleared.', 'info'); });
    }

    // ═══════════ TOOLTIPS ═══════════
    const tooltip = document.getElementById('tooltip');
    document.addEventListener('mouseover', e => {
        const tip = e.target.closest('.help-tip');
        if (tip && tip.dataset.tip) {
            tooltip.textContent = tip.dataset.tip;
            tooltip.classList.remove('hidden');
            const r = tip.getBoundingClientRect();
            tooltip.style.left = Math.min(r.left, window.innerWidth - 280) + 'px';
            tooltip.style.top = (r.bottom + 8) + 'px';
        }
    });
    document.addEventListener('mouseout', e => {
        if (e.target.closest('.help-tip')) tooltip.classList.add('hidden');
    });

    document.getElementById('help-toggle-btn')?.addEventListener('click', () => {
        helpMode = !helpMode;
        document.getElementById('help-toggle-btn').classList.toggle('active', helpMode);
        document.querySelectorAll('.help-tip').forEach(h => h.style.display = helpMode ? 'inline-flex' : '');
    });

    // ═══════════ TOAST ═══════════
    function showToast(message, type = 'info') {
        const toast = document.getElementById('toast');
        toast.textContent = message;
        toast.className = `toast ${type}`;
        clearTimeout(toast._timer);
        toast._timer = setTimeout(() => toast.classList.add('hidden'), 3500);
    }

    // ═══════════ HERO NEURAL NETWORK ═══════════
    const nnCanvas = document.getElementById('nn-canvas');
    if (nnCanvas) {
        const ctx = nnCanvas.getContext('2d');
        let cW, cH, nodes = [], edges = [], mouse = { x: -1e3, y: -1e3 };
        function resizeNN() {
            const r = nnCanvas.parentElement.getBoundingClientRect();
            const dpr = window.devicePixelRatio || 1;
            cW = r.width; cH = r.height;
            nnCanvas.width = cW * dpr; nnCanvas.height = cH * dpr;
            ctx.scale(dpr, dpr);
            nnCanvas.style.width = cW + 'px'; nnCanvas.style.height = cH + 'px';
        }
        function initNN() {
            resizeNN(); nodes = []; edges = [];
            const layers = [4, 6, 8, 6, 4, 2];
            layers.forEach((cnt, li) => {
                const x = cW / (layers.length + 1) * (li + 1);
                for (let ni = 0; ni < cnt; ni++) {
                    const y = cH / (cnt + 1) * (ni + 1);
                    nodes.push({ x, y, bx: x, by: y, layer: li, r: 4 + Math.random() * 2, ph: Math.random() * 6.28, sp: 0.3 + Math.random() * 0.5, bias: Math.random() > 0.85 });
                }
            });
            for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++)
                if (nodes[j].layer === nodes[i].layer + 1 && Math.random() > 0.3)
                    edges.push({ from: i, to: j, flow: Math.random(), speed: 0.5 + Math.random() });
        }
        nnCanvas.parentElement.addEventListener('mousemove', e => { const r = nnCanvas.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; });
        nnCanvas.parentElement.addEventListener('mouseleave', () => { mouse.x = -1e3; mouse.y = -1e3; });
        function drawNN(time) {
            ctx.clearRect(0, 0, cW, cH); const t = time * .001;
            nodes.forEach(n => { n.x = n.bx + Math.sin(t * n.sp + n.ph) * 3; n.y = n.by + Math.cos(t * n.sp * .7 + n.ph) * 3; });
            edges.forEach(e => {
                const a = nodes[e.from], b = nodes[e.to], fl = (t * e.speed + e.flow) % 1;
                const dx = mouse.x - (a.x + b.x) / 2, dy = mouse.y - (a.y + b.y) / 2, pr = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / 150);
                ctx.strokeStyle = `rgba(99,102,241,${.06 + pr * .15})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
                const fx = a.x + (b.x - a.x) * fl, fy = a.y + (b.y - a.y) * fl;
                ctx.fillStyle = (a.bias || b.bias) ? `rgba(236,72,153,${.4 + pr * .5})` : `rgba(99,102,241,${.3 + pr * .5})`;
                ctx.beginPath(); ctx.arc(fx, fy, 1.5 + pr, 0, Math.PI * 2); ctx.fill();
            });
            nodes.forEach(n => {
                const dx = mouse.x - n.x, dy = mouse.y - n.y, pr = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / 120);
                const r = n.r + pr * 3;
                const grad = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, r * 3);
                if (n.bias) { grad.addColorStop(0, `rgba(236,72,153,${.8 + pr * .2})`); grad.addColorStop(1, 'rgba(236,72,153,0)'); }
                else { grad.addColorStop(0, `rgba(99,102,241,${.5 + pr * .5})`); grad.addColorStop(1, 'rgba(99,102,241,0)'); }
                ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(n.x, n.y, r * 3, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = n.bias ? `rgba(236,72,153,${.8 + pr * .2})` : `rgba(168,85,247,${.7 + pr * .3})`;
                ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.fill();
            });
            requestAnimationFrame(drawNN);
        }
        initNN(); requestAnimationFrame(drawNN); window.addEventListener('resize', initNN);
    }

    // ═══════════ ONBOARDING TOUR ═══════════
    const tourSteps = [
        { title: '👋 Welcome to UnbiasedAI!', body: 'This tool helps you detect and mitigate bias in machine learning models — all processing happens in your browser. Your data never leaves your machine.' },
        { title: '📂 Step 1: Upload Data', body: 'Upload a CSV with your model\'s predictions and actual outcomes, or try one of our sample datasets with realistic bias patterns built in.' },
        { title: '⚙️ Step 2: Smart Configure', body: 'We auto-detect which columns are outcomes, predictions, and sensitive attributes. Just review and adjust if needed.' },
        { title: '📊 Step 3: Deep Analysis', body: '7 fairness metrics, radar charts, per-group breakdowns, model performance, threshold explorer, proxy variable detection, and AI-powered recommendations.' },
        { title: '🔧 Step 4: Mitigate & Export', body: 'Apply debiasing strategies, compare all 3 methods side-by-side, and download compliance-ready audit reports.' },
        { title: '⌨️ Pro Tips', body: 'Use keyboard shortcuts (press ? anytime) for quick navigation. The help button (?) toggles contextual tooltips throughout the app.' },
    ];
    let tourIdx = 0;

    function showTour() {
        if (localStorage.getItem('unbiasedai_tour_done')) return;
        const overlay = document.getElementById('tour-overlay');
        overlay.classList.remove('hidden');
        renderTourStep();
    }

    function renderTourStep() {
        document.getElementById('tour-title').textContent = tourSteps[tourIdx].title;
        document.getElementById('tour-body').textContent = tourSteps[tourIdx].body;
        document.getElementById('tour-indicator').innerHTML = tourSteps.map((_, i) =>
            `<div class="tour-dot ${i === tourIdx ? 'active' : ''}"></div>`
        ).join('');
        document.getElementById('tour-next').textContent = tourIdx === tourSteps.length - 1 ? 'Get Started! 🚀' : 'Next →';
    }

    document.getElementById('tour-next')?.addEventListener('click', () => {
        tourIdx++;
        if (tourIdx >= tourSteps.length) {
            document.getElementById('tour-overlay').classList.add('hidden');
            localStorage.setItem('unbiasedai_tour_done', '1');
        } else renderTourStep();
    });
    document.getElementById('tour-skip')?.addEventListener('click', () => {
        document.getElementById('tour-overlay').classList.add('hidden');
        localStorage.setItem('unbiasedai_tour_done', '1');
    });
    setTimeout(showTour, 800);

    // ═══════════ KEYBOARD SHORTCUTS ═══════════
    document.getElementById('keyboard-shortcuts-btn')?.addEventListener('click', () => {
        document.getElementById('shortcuts-modal').classList.toggle('hidden');
    });
    document.getElementById('shortcuts-close')?.addEventListener('click', () => {
        document.getElementById('shortcuts-modal').classList.add('hidden');
    });
    document.getElementById('compare-close')?.addEventListener('click', () => {
        document.getElementById('compare-modal').classList.add('hidden');
    });

    document.addEventListener('keydown', e => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
        const key = e.key;
        if (key === 'Escape') {
            document.querySelectorAll('.modal-overlay,.tour-overlay').forEach(m => m.classList.add('hidden'));
            return;
        }
        if (key === '?') { document.getElementById('shortcuts-modal').classList.toggle('hidden'); return; }
        if (key === '1') { switchView('tool'); showStep('upload'); }
        if (key === '2' && currentData) { switchView('tool'); showStep('configure'); }
        if (key === '3' && currentAnalysis) { switchView('tool'); showStep('analyze'); }
        if (key === '4' && currentAnalysis) { switchView('tool'); showStep('mitigate'); }
        if (key === 'h' || key === 'H') switchView('landing');
        if (key === 'r' || key === 'R') document.getElementById('run-analysis-btn')?.click();
        if (key === 'n' || key === 'N') { resetAudit(); switchView('tool'); }
    });

    // ═══════════ DATA QUALITY WARNINGS ═══════════
    function checkDataQuality(data) {
        const warnings = [];
        const profile = BiasEngine.profileData(data);

        if (profile.totalRows < 100) warnings.push({ type: 'error', icon: '🚨', text: `Only ${profile.totalRows} rows — results may be unreliable. We recommend at least 500 rows for meaningful bias analysis.` });
        else if (profile.totalRows < 500) warnings.push({ type: 'warn', icon: '⚠️', text: `${profile.totalRows} rows — consider using more data for robust results. Small samples can lead to misleading fairness metrics.` });

        const highMissing = profile.columns.filter(c => c.missingPct > 0.05);
        if (highMissing.length > 0) warnings.push({ type: 'warn', icon: '⚠️', text: `${highMissing.length} column(s) have >5% missing values: ${highMissing.map(c => c.name).join(', ')}. Missing data can bias results.` });

        const binaryCols = profile.columns.filter(c => c.type === 'binary');
        if (binaryCols.length === 0) warnings.push({ type: 'warn', icon: '⚠️', text: 'No binary columns detected. Outcome and prediction columns should be binary (e.g., 0/1, Yes/No).' });

        const lowCard = profile.columns.filter(c => c.type === 'categorical' && c.unique > 20);
        if (lowCard.length > 0) warnings.push({ type: 'info', icon: 'ℹ️', text: `High cardinality columns detected: ${lowCard.map(c => c.name + ' (' + c.unique + ')').join(', ')}. These are likely IDs, not useful for bias analysis.` });

        const container = document.getElementById('quality-warnings');
        if (warnings.length > 0) {
            container.classList.remove('hidden');
            container.innerHTML = warnings.map(w => `<div class="qw-item ${w.type}"><span class="qw-icon">${w.icon}</span><span>${w.text}</span></div>`).join('');
        } else {
            container.classList.add('hidden');
        }
    }

    // ═══════════ SMART RECOMMENDATIONS ═══════════
    function renderRecommendations(result) {
        const recos = [];
        const m = result.metrics;
        const p = result.performance;

        // Per-metric recommendations
        if (!m.spd.fair) recos.push({ severity: 'critical', icon: '🚨', title: 'Statistical Parity Violation', body: `The model selects favorable outcomes at significantly different rates across groups (${m.spd.value.toFixed(3)}). This means ${m.spd.value < 0 ? 'unprivileged groups are getting fewer' : 'privileged groups are getting fewer'} positive outcomes proportionally. Consider re-weighting or threshold adjustment.`, action: 'Apply Re-weighting →', actionFn: () => { showStep('mitigate'); } });
        if (!m.di.fair) recos.push({ severity: 'critical', icon: '⚖️', title: 'Disparate Impact (4/5ths Rule)', body: `The disparate impact ratio is ${m.di.value.toFixed(3)}, which violates the 80% rule used in employment law. This could expose the organization to legal liability under anti-discrimination regulations.`, action: 'View Mitigation Options →', actionFn: () => { showStep('mitigate'); } });
        if (!m.eod.fair) recos.push({ severity: 'warning', icon: '🎯', title: 'Unequal Opportunity', body: `True positive rates differ between groups (Δ=${m.eod.value.toFixed(3)}). The model is better at correctly identifying deserving individuals in one group over another.`, action: 'Try Threshold Adjustment →', actionFn: () => { showStep('mitigate'); document.querySelector('input[value="threshold"]')?.click(); } });
        if (!m.aod.fair) recos.push({ severity: 'warning', icon: '📊', title: 'Average Odds Imbalance', body: `Both error rates (FPR and TPR) differ between groups. Consider applying reject-option classification to re-balance predictions near the decision boundary.` });
        if (!m.fprd.fair) recos.push({ severity: 'warning', icon: '🚫', title: 'False Positive Rate Gap', body: `One group is receiving more false positives than another (Δ=${m.fprd.value.toFixed(3)}). This means incorrect favorable predictions are unevenly distributed.` });

        // Performance-based recommendations
        if (p.accuracy < 0.6) recos.push({ severity: 'critical', icon: '📉', title: 'Low Model Accuracy', body: `Overall accuracy is only ${(p.accuracy * 100).toFixed(1)}%. The model may not be reliable enough for deployment. Consider retraining before focusing on fairness.` });
        if (p.f1 < 0.5) recos.push({ severity: 'warning', icon: '🔧', title: 'Poor F1 Score', body: `The F1 score (${(p.f1 * 100).toFixed(1)}%) indicates a poor balance between precision and recall. The model may need fundamental improvements.` });

        // Positive recommendations
        if (Object.values(m).every(met => met.fair)) recos.push({ severity: 'good', icon: '✅', title: 'All Metrics Pass!', body: 'Congratulations — all fairness metrics are within acceptable thresholds. Continue monitoring for drift over time and re-audit when the model is retrained.' });
        if (p.accuracy >= 0.85) recos.push({ severity: 'good', icon: '🎯', title: 'Strong Model Performance', body: `Accuracy of ${(p.accuracy * 100).toFixed(1)}% with reasonable fairness indicates a well-performing model. Focus on maintaining these metrics in production.` });

        // Correlation-based
        const corrs = BiasEngine.computeCorrelations(currentData, currentConfig.sensitive);
        const proxies = corrs.filter(c => c.isProxy);
        if (proxies.length > 0) recos.push({ severity: 'warning', icon: '🔗', title: 'Proxy Variables Detected', body: `${proxies.length} feature(s) are highly correlated with the sensitive attribute: ${proxies.map(c => c.column).join(', ')}. Even if you remove the protected attribute, these proxies can re-introduce bias.` });

        const grid = document.getElementById('reco-grid');
        grid.innerHTML = recos.map((r, i) => `<div class="reco-card ${r.severity}">
            <div class="rc-header"><span class="rc-icon">${r.icon}</span><span class="rc-title">${r.title}</span><span class="rc-severity">${r.severity}</span></div>
            <div class="rc-body">${r.body}</div>
            ${r.action ? `<span class="rc-action" data-reco-idx="${i}">${r.action}</span>` : ''}
        </div>`).join('');

        grid.querySelectorAll('.rc-action').forEach(el => {
            const idx = parseInt(el.dataset.recoIdx);
            if (recos[idx].actionFn) el.addEventListener('click', recos[idx].actionFn);
        });
    }

    // ═══════════ COPY METRICS TO CLIPBOARD ═══════════
    document.getElementById('copy-metrics-btn')?.addEventListener('click', () => {
        if (!currentAnalysis) return;
        const lines = [`UnbiasedAI Audit: ${datasetName}`, `Fairness Score: ${currentAnalysis.fairnessScore}/100`, ''];
        for (const [, m] of Object.entries(currentAnalysis.metrics)) {
            lines.push(`${m.name}: ${m.value.toFixed(4)} [${m.fair ? 'PASS' : 'FAIL'}]`);
        }
        lines.push('', `Performance: Acc=${(currentAnalysis.performance.accuracy * 100).toFixed(1)}% F1=${(currentAnalysis.performance.f1 * 100).toFixed(1)}%`);
        navigator.clipboard.writeText(lines.join('\n')).then(() => showToast('Metrics copied to clipboard!', 'success'));
    });

    // ═══════════ QUICK COMPARE ALL 3 MITIGATIONS ═══════════
    document.getElementById('compare-all-btn')?.addEventListener('click', () => {
        if (!currentData || !currentConfig || !currentAnalysis) return;
        const methods = ['reweighting', 'threshold', 'reject-option'];
        const names = ['Re-weighting', 'Group Thresholds', 'Reject Option'];
        const results = methods.map(m => {
            try {
                const md = BiasEngine.applyMitigation(m, currentData, currentConfig);
                return BiasEngine.analyze(md, currentConfig);
            } catch { return null; }
        });

        let html = '<table class="compare-all-table"><thead><tr><th>Metric</th><th>Original</th>';
        names.forEach(n => html += `<th>${n}</th>`);
        html += '</tr></thead><tbody>';

        const metricsKeys = Object.keys(currentAnalysis.metrics);
        for (const key of metricsKeys) {
            const origVal = currentAnalysis.metrics[key].value;
            const afterVals = results.map(r => r ? r.metrics[key].value : null);
            const bestIdx = afterVals.reduce((best, v, i) => {
                if (v === null) return best;
                const closeness = key === 'di' ? Math.abs(v - 1) : Math.abs(v);
                const bestCloseness = best === -1 ? Infinity : (key === 'di' ? Math.abs(afterVals[best] - 1) : Math.abs(afterVals[best]));
                return closeness < bestCloseness ? i : best;
            }, -1);
            html += `<tr><td><strong>${currentAnalysis.metrics[key].name}</strong></td><td>${origVal.toFixed(4)}</td>`;
            afterVals.forEach((v, i) => html += `<td class="${i === bestIdx ? 'best-value' : ''}">${v !== null ? v.toFixed(4) : '—'}</td>`);
            html += '</tr>';
        }

        // Overall scores
        html += '<tr class="winner-row"><td><strong>Fairness Score</strong></td>';
        html += `<td>${currentAnalysis.fairnessScore}/100</td>`;
        results.forEach(r => html += `<td>${r ? r.fairnessScore + '/100' : '—'}</td>`);
        html += '</tr>';

        html += '<tr><td><strong>Accuracy</strong></td>';
        html += `<td>${(currentAnalysis.performance.accuracy * 100).toFixed(1)}%</td>`;
        results.forEach(r => html += `<td>${r ? (r.performance.accuracy * 100).toFixed(1) + '%' : '—'}</td>`);
        html += '</tr></tbody></table>';

        // Summary
        const scores = results.map(r => r ? r.fairnessScore : 0);
        const bestMethod = scores.indexOf(Math.max(...scores));
        html += `<div style="margin-top:16px;padding:14px;background:rgba(34,197,94,.06);border:1px solid rgba(34,197,94,.2);border-radius:12px;font-size:.88rem">
            <strong>🏆 Best Strategy: ${names[bestMethod]}</strong> — achieves fairness score of ${scores[bestMethod]}/100
            (improvement of +${scores[bestMethod] - currentAnalysis.fairnessScore} points)
        </div>`;

        document.getElementById('compare-modal-body').innerHTML = html;
        document.getElementById('compare-modal').classList.remove('hidden');
    });

    // ═══════════ MULTI-ATTRIBUTE ANALYSIS ═══════════
    function initMultiAttr() {
        if (!currentData || !currentConfig) return;
        const profile = BiasEngine.profileData(currentData);
        const catCols = profile.columns.filter(c => (c.type === 'categorical' || c.type === 'binary') && c.unique >= 2 && c.unique <= 20 && c.name !== currentConfig.outcome && c.name !== currentConfig.prediction);

        document.getElementById('multiattr-controls').innerHTML = catCols.map(c =>
            `<label class="multiattr-check"><input type="checkbox" value="${c.name}" ${c.name === currentConfig.sensitive ? 'checked disabled' : ''}>${c.name} (${c.unique} groups)</label>`
        ).join('');
    }

    document.getElementById('run-multiattr-btn')?.addEventListener('click', () => {
        if (!currentData || !currentConfig) return;
        const selected = [...document.querySelectorAll('#multiattr-controls input:checked')].map(i => i.value);
        if (selected.length === 0) return showToast('Select at least one attribute.', 'error');

        const results = [];
        for (const attr of selected) {
            const vals = BiasEngine.uniqueValues(currentData.rows, currentData.headers.indexOf(attr));
            // Use the most common value as privileged for non-primary attributes
            const counts = {};
            currentData.rows.forEach(r => { const v = r[currentData.headers.indexOf(attr)]; counts[v] = (counts[v] || 0) + 1; });
            const priv = attr === currentConfig.sensitive ? currentConfig.privileged : Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
            const cfg = { ...currentConfig, sensitive: attr, privileged: priv };
            try {
                const analysis = BiasEngine.analyze(currentData, cfg);
                results.push({ attr, priv, analysis });
            } catch (e) { /* skip */ }
        }

        document.getElementById('multiattr-results').innerHTML = results.map(r => {
            const score = r.analysis.fairnessScore;
            const color = score >= 70 ? 'var(--accent-green)' : score >= 40 ? 'var(--accent-amber)' : 'var(--accent-red)';
            return `<div class="multiattr-result-card">
                <h4><span>${r.attr} (privileged: ${r.priv})</span><span class="ma-score" style="color:${color}">${score}/100</span></h4>
                <div class="multiattr-metrics">${Object.values(r.analysis.metrics).map(m =>
                    `<span class="multiattr-chip ${m.fair ? 'pass' : 'fail'}">${m.name.split(' ').map(w => w[0]).join('')}: ${m.value.toFixed(3)}</span>`
                ).join('')}</div>
            </div>`;
        }).join('') || '<div class="empty-state">No results.</div>';

        showToast(`Analyzed ${results.length} attributes!`, 'success');
    });

    // ═══════════ COLUMN HIGHLIGHTING ═══════════
    function highlightColumns() {
        if (!currentData || !currentConfig) return;
        const indices = [
            currentData.headers.indexOf(currentConfig.outcome),
            currentData.headers.indexOf(currentConfig.prediction),
            currentData.headers.indexOf(currentConfig.sensitive)
        ].filter(i => i >= 0);

        document.querySelectorAll('#data-table th, #data-table td').forEach(el => el.classList.remove('highlighted'));
        document.querySelectorAll('#data-table tr').forEach(tr => {
            const cells = tr.querySelectorAll('th, td');
            indices.forEach(idx => { if (cells[idx]) cells[idx].classList.add('highlighted'); });
        });
    }

    // Hook column highlighting into config changes
    const origValidate = validateConfig;
    // Override to add highlighting
    ['col-outcome', 'col-prediction', 'col-sensitive', 'col-privileged', 'col-favorable'].forEach(id => {
        document.getElementById(id)?.addEventListener('change', () => {
            setTimeout(highlightColumns, 50);
        });
    });

    // ═══════════ ENHANCED ANALYSIS PIPELINE ═══════════
    // Patch renderAnalysis to also render recommendations and init multi-attr
    const origRenderAnalysis = renderAnalysis;
    renderAnalysis = function(result) {
        origRenderAnalysis(result);
        renderRecommendations(result);
        initMultiAttr();
    };

    // ═══════════ ENHANCED DATA LOAD ═══════════
    // Patch loadData to include data quality checks
    const origLoadData = loadData;
    // We can't easily override, so we hook into the data flow in the existing loadData call
    // Quality checks will run when profiling section renders
    const origRenderProfile = renderProfile;
    renderProfile = function(parsed) {
        origRenderProfile(parsed);
        checkDataQuality(parsed);
    };

})();
