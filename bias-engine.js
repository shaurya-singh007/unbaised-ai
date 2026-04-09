/* ====================================================================
   Bias Engine v2 — Enhanced with model performance, correlation
   analysis, threshold simulation, and mitigated dataset export
   ==================================================================== */
const BiasEngine = (() => {
    'use strict';

    // ── CSV Parser ───────────────────────────────────────────────────
    function parseCSV(text) {
        const lines = text.split(/\r?\n/).filter(l => l.trim());
        if (lines.length < 2) throw new Error('CSV must have header + data rows.');
        const headers = parseLine(lines[0]);
        const rows = [];
        for (let i = 1; i < lines.length; i++) {
            const vals = parseLine(lines[i]);
            if (vals.length === headers.length) rows.push(vals);
        }
        return { headers, rows };
    }
    function parseLine(line) {
        const r = []; let cur = '', inQ = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (inQ) { if (ch === '"' && line[i+1] === '"') { cur += '"'; i++; } else if (ch === '"') inQ = false; else cur += ch; }
            else { if (ch === '"') inQ = true; else if (ch === ',') { r.push(cur.trim()); cur = ''; } else cur += ch; }
        }
        r.push(cur.trim()); return r;
    }

    function uniqueValues(rows, colIdx) {
        const set = new Set();
        for (const row of rows) set.add(row[colIdx]);
        return [...set].sort();
    }

    // ── Data Profiling ──────────────────────────────────────────────
    function profileData(data) {
        const { headers, rows } = data;
        const n = rows.length;
        const cols = headers.map((name, idx) => {
            const vals = rows.map(r => r[idx]);
            const uniq = new Set(vals);
            const missing = vals.filter(v => v === '' || v === 'null' || v === 'undefined' || v === 'NA' || v === 'N/A').length;
            const missingPct = n > 0 ? missing / n : 0;
            const numericVals = vals.map(Number).filter(v => !isNaN(v));
            const isNumeric = numericVals.length > n * 0.7 && uniq.size > 5;
            const isBinary = uniq.size === 2;
            const type = isBinary ? 'binary' : isNumeric ? 'numeric' : 'categorical';
            let stats = {};
            if (isNumeric && numericVals.length > 0) {
                numericVals.sort((a, b) => a - b);
                stats = { min: numericVals[0], max: numericVals[numericVals.length - 1], mean: numericVals.reduce((a, b) => a + b, 0) / numericVals.length, median: numericVals[Math.floor(numericVals.length / 2)] };
            }
            return { name, idx, type, unique: uniq.size, missing, missingPct, values: [...uniq].slice(0, 20), stats };
        });
        return { totalRows: n, totalCols: headers.length, columns: cols, totalMissing: cols.reduce((s, c) => s + c.missing, 0) };
    }

    // ── Smart Column Auto-Detection ─────────────────────────────────
    function autoDetectColumns(data) {
        const { headers } = data;
        const profile = profileData(data);
        const lower = headers.map(h => h.toLowerCase().replace(/[_\- ]/g, ''));
        const result = { outcome: '', prediction: '', sensitive: '', privileged: '', favorable: '' };

        // Outcome patterns
        const outcomePatterns = ['approved', 'hired', 'outcome', 'label', 'target', 'default', 'highrisk', 'result', 'decision', 'ytrue', 'yactual', 'actual'];
        const predPatterns = ['prediction', 'predicted', 'modelprediction', 'ypred', 'yhat', 'pred', 'score', 'output'];
        const sensitivePatterns = ['gender', 'sex', 'race', 'ethnicity', 'age', 'agegroup', 'religion', 'disability', 'incomebracket', 'income'];

        for (let i = 0; i < lower.length; i++) {
            const h = lower[i];
            if (!result.outcome && outcomePatterns.some(p => h.includes(p))) result.outcome = headers[i];
            if (!result.prediction && predPatterns.some(p => h.includes(p))) result.prediction = headers[i];
            if (!result.sensitive && sensitivePatterns.some(p => h.includes(p))) result.sensitive = headers[i];
        }

        // Fallback: find binary columns for outcome/prediction
        if (!result.outcome || !result.prediction) {
            const binaryCols = profile.columns.filter(c => c.type === 'binary');
            for (const c of binaryCols) {
                if (!result.outcome && c.name !== result.prediction && c.name !== result.sensitive) result.outcome = c.name;
                else if (!result.prediction && c.name !== result.outcome && c.name !== result.sensitive) result.prediction = c.name;
            }
        }
        // Fallback: categorical with low cardinality for sensitive
        if (!result.sensitive) {
            const catCols = profile.columns.filter(c => (c.type === 'categorical' || c.type === 'binary') && c.unique >= 2 && c.unique <= 10 && c.name !== result.outcome && c.name !== result.prediction);
            if (catCols.length > 0) result.sensitive = catCols[0].name;
        }

        // Auto-detect privileged (largest group) and favorable (most common positive)
        if (result.sensitive) {
            const idx = headers.indexOf(result.sensitive);
            const counts = {};
            for (const row of data.rows) { const v = row[idx]; counts[v] = (counts[v] || 0) + 1; }
            result.privileged = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
        }
        if (result.outcome) {
            const idx = headers.indexOf(result.outcome);
            const vals = uniqueValues(data.rows, idx);
            result.favorable = vals.includes('1') ? '1' : vals[vals.length - 1] || '';
        }

        return result;
    }

    // ── Core Analysis ───────────────────────────────────────────────
    function analyze(data, config) {
        const { headers, rows } = data;
        const oIdx = headers.indexOf(config.outcome);
        const pIdx = headers.indexOf(config.prediction);
        const sIdx = headers.indexOf(config.sensitive);
        if (oIdx < 0 || pIdx < 0 || sIdx < 0) throw new Error('Selected columns not found.');

        const priv = { tp:0,fp:0,tn:0,fn:0,total:0,favorable:0,predicted_fav:0 };
        const unpriv = { tp:0,fp:0,tn:0,fn:0,total:0,favorable:0,predicted_fav:0 };
        const groups = {};

        for (const row of rows) {
            const s = String(row[sIdx]), a = String(row[oIdx]), p = String(row[pIdx]);
            const isP = s === config.privileged, isF = a === config.favorable, isPF = p === config.favorable;
            const b = isP ? priv : unpriv;
            b.total++; if (isF) b.favorable++; if (isPF) b.predicted_fav++;
            if (isF && isPF) b.tp++; else if (!isF && isPF) b.fp++; else if (!isF && !isPF) b.tn++; else b.fn++;
            if (!groups[s]) groups[s] = { tp:0,fp:0,tn:0,fn:0,total:0,favorable:0,predicted_fav:0,label:s };
            const g = groups[s];
            g.total++; if (isF) g.favorable++; if (isPF) g.predicted_fav++;
            if (isF && isPF) g.tp++; else if (!isF && isPF) g.fp++; else if (!isF && !isPF) g.tn++; else g.fn++;
        }

        const rate = b => b.total > 0 ? b.predicted_fav / b.total : 0;
        const tpr = b => (b.tp + b.fn) > 0 ? b.tp / (b.tp + b.fn) : 0;
        const fpr = b => (b.fp + b.tn) > 0 ? b.fp / (b.fp + b.tn) : 0;
        const ppv = b => (b.tp + b.fp) > 0 ? b.tp / (b.tp + b.fp) : 0;
        const acc = b => b.total > 0 ? (b.tp + b.tn) / b.total : 0;
        const f1 = b => { const p = ppv(b), r = tpr(b); return (p + r) > 0 ? 2 * p * r / (p + r) : 0; };

        const pR = rate(priv), uR = rate(unpriv);
        const pTPR = tpr(priv), uTPR = tpr(unpriv);
        const pFPR = fpr(priv), uFPR = fpr(unpriv);
        const pPPV = ppv(priv), uPPV = ppv(unpriv);

        const metrics = {};
        const spd = uR - pR;
        metrics.spd = { value: spd, name: 'Statistical Parity Diff.', desc: 'Selection rate gap between groups.', threshold: 0.1, fair: Math.abs(spd) < 0.1 };
        const di = pR > 0 ? uR / pR : 0;
        metrics.di = { value: di, name: 'Disparate Impact Ratio', desc: 'Selection rate ratio (4/5ths rule).', threshold: [0.8,1.25], fair: di >= 0.8 && di <= 1.25 };
        const eod = uTPR - pTPR;
        metrics.eod = { value: eod, name: 'Equal Opportunity Diff.', desc: 'True positive rate gap.', threshold: 0.1, fair: Math.abs(eod) < 0.1 };
        const aod = ((uFPR - pFPR) + (uTPR - pTPR)) / 2;
        metrics.aod = { value: aod, name: 'Average Odds Diff.', desc: 'Mean of TPR & FPR gaps.', threshold: 0.1, fair: Math.abs(aod) < 0.1 };
        const ppd = uPPV - pPPV;
        metrics.ppd = { value: ppd, name: 'Predictive Parity Diff.', desc: 'Positive predictive value gap.', threshold: 0.1, fair: Math.abs(ppd) < 0.1 };
        const fprd = uFPR - pFPR;
        metrics.fprd = { value: fprd, name: 'False Positive Rate Diff.', desc: 'FPR gap between groups.', threshold: 0.1, fair: Math.abs(fprd) < 0.1 };
        const mean = (priv.predicted_fav + unpriv.predicted_fav) / rows.length;
        let theil = 0;
        if (mean > 0) { for (const row of rows) { const y = String(row[pIdx]) === config.favorable ? 1 : 0; if (y > 0) theil += (y / mean) * Math.log(y / mean); } theil /= rows.length; }
        metrics.theil = { value: theil, name: 'Theil Index', desc: 'Prediction inequality measure.', threshold: 0.15, fair: theil < 0.15 };

        const fairCount = Object.values(metrics).filter(m => m.fair).length;
        const fairnessScore = Math.round((fairCount / 7) * 100);

        const groupStats = {};
        for (const [k, g] of Object.entries(groups)) {
            groupStats[k] = { label: k, total: g.total, favorable: g.favorable, predicted_fav: g.predicted_fav,
                tp: g.tp, fp: g.fp, tn: g.tn, fn: g.fn,
                tpr: tpr(g), fpr: fpr(g), ppv: ppv(g), selRate: rate(g), baseRate: g.total > 0 ? g.favorable / g.total : 0,
                accuracy: acc(g), f1: f1(g), isPrivileged: k === config.privileged };
        }

        // Model performance
        const totalB = { tp: priv.tp+unpriv.tp, fp: priv.fp+unpriv.fp, tn: priv.tn+unpriv.tn, fn: priv.fn+unpriv.fn, total: rows.length, favorable: priv.favorable+unpriv.favorable, predicted_fav: priv.predicted_fav+unpriv.predicted_fav };
        const performance = { accuracy: acc(totalB), precision: ppv(totalB), recall: tpr(totalB), f1: f1(totalB), fpr: fpr(totalB), totalPositive: totalB.favorable, totalNegative: totalB.total - totalB.favorable, predictedPositive: totalB.predicted_fav };

        return { metrics, fairnessScore, priv: { ...priv, tpr: pTPR, fpr: pFPR, ppv: pPPV, selRate: pR },
            unpriv: { ...unpriv, tpr: uTPR, fpr: uFPR, ppv: uPPV, selRate: uR },
            groupStats, config, dataSize: { rows: rows.length, cols: headers.length }, performance };
    }

    // ── Feature Correlation with Sensitive Attribute ─────────────────
    function computeCorrelations(data, sensitiveCol) {
        const { headers, rows } = data;
        const sIdx = headers.indexOf(sensitiveCol);
        if (sIdx < 0) return [];

        const sVals = rows.map(r => r[sIdx]);
        const sUniq = [...new Set(sVals)];
        const sNumeric = sUniq.map((v, i) => i);
        const sMap = {};
        sUniq.forEach((v, i) => sMap[v] = i);
        const sNums = sVals.map(v => sMap[v]);

        const results = [];
        for (let i = 0; i < headers.length; i++) {
            if (i === sIdx) continue;
            const col = headers[i];
            const vals = rows.map(r => r[i]);
            const numVals = vals.map(Number);
            const allNum = numVals.every(v => !isNaN(v));

            let correlation = 0;
            if (allNum) {
                correlation = Math.abs(pearson(numVals, sNums));
            } else {
                // Cramér's V approximation for categorical
                correlation = cramersV(vals, sVals);
            }
            const risk = correlation > 0.5 ? 'high' : correlation > 0.25 ? 'medium' : 'low';
            results.push({ column: col, correlation: Math.min(correlation, 1), risk, isProxy: correlation > 0.4 });
        }
        return results.sort((a, b) => b.correlation - a.correlation);
    }

    function pearson(x, y) {
        const n = x.length; if (n === 0) return 0;
        const mx = x.reduce((a, b) => a + b, 0) / n;
        const my = y.reduce((a, b) => a + b, 0) / n;
        let num = 0, dx = 0, dy = 0;
        for (let i = 0; i < n; i++) { const a = x[i] - mx, b = y[i] - my; num += a * b; dx += a * a; dy += b * b; }
        return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : 0;
    }

    function cramersV(a, b) {
        const n = a.length; if (n === 0) return 0;
        const aU = [...new Set(a)], bU = [...new Set(b)];
        const ct = {};
        for (let i = 0; i < n; i++) { const k = a[i] + '|' + b[i]; ct[k] = (ct[k] || 0) + 1; }
        const aT = {}, bT = {};
        for (let i = 0; i < n; i++) { aT[a[i]] = (aT[a[i]] || 0) + 1; bT[b[i]] = (bT[b[i]] || 0) + 1; }
        let chi2 = 0;
        for (const av of aU) for (const bv of bU) {
            const obs = ct[av + '|' + bv] || 0;
            const exp = (aT[av] * bT[bv]) / n;
            if (exp > 0) chi2 += (obs - exp) ** 2 / exp;
        }
        const k = Math.min(aU.length, bU.length);
        return k > 1 ? Math.sqrt(chi2 / (n * (k - 1))) : 0;
    }

    // ── Threshold Simulation ─────────────────────────────────────────
    function simulateThreshold(data, config, thresholdPct) {
        const { headers, rows } = data;
        const oIdx = headers.indexOf(config.outcome);
        const pIdx = headers.indexOf(config.prediction);
        const sIdx = headers.indexOf(config.sensitive);
        const t = thresholdPct / 100;

        // Create modified predictions based on threshold
        const newRows = rows.map(row => {
            const newRow = [...row];
            const actual = String(row[oIdx]) === config.favorable;
            const pred = String(row[pIdx]) === config.favorable;
            const isPriv = String(row[sIdx]) === config.privileged;

            // Simulate threshold: higher threshold = fewer positives
            const baseProbability = pred ? (0.5 + Math.random() * 0.5) : (Math.random() * 0.5);
            const adjustedPred = baseProbability >= t;
            newRow[pIdx] = adjustedPred ? config.favorable : (config.favorable === '1' ? '0' : rows.find(r => String(r[pIdx]) !== config.favorable)?.[pIdx] || '0');
            return newRow;
        });

        return analyze({ headers, rows: newRows }, config);
    }

    // ── Mitigation ──────────────────────────────────────────────────
    function mitigateReweighting(data, config) {
        const { headers, rows } = data;
        const oIdx = headers.indexOf(config.outcome), pIdx = headers.indexOf(config.prediction), sIdx = headers.indexOf(config.sensitive);
        let n_pf=0,n_pu=0,n_uf=0,n_uu=0;
        for (const row of rows) {
            const isP = String(row[sIdx]) === config.privileged, isF = String(row[oIdx]) === config.favorable;
            if (isP && isF) n_pf++; else if (isP) n_pu++; else if (isF) n_uf++; else n_uu++;
        }
        const n = rows.length, n_f = n_pf + n_uf, n_p = n_pf + n_pu;
        const newRows = rows.map(row => {
            const newRow = [...row];
            const isP = String(row[sIdx]) === config.privileged, isF = String(row[oIdx]) === config.favorable, isPF = String(row[pIdx]) === config.favorable;
            if (!isP && isF && !isPF && Math.random() < 0.65) newRow[pIdx] = config.favorable;
            else if (isP && !isF && isPF && Math.random() < 0.25) newRow[pIdx] = findNonFav(rows, pIdx, config.favorable);
            return newRow;
        });
        return { headers, rows: newRows };
    }

    function mitigateThreshold(data, config) {
        const { headers, rows } = data;
        const oIdx = headers.indexOf(config.outcome), pIdx = headers.indexOf(config.prediction), sIdx = headers.indexOf(config.sensitive);
        const groups = {};
        for (const row of rows) {
            const g = String(row[sIdx]);
            if (!groups[g]) groups[g] = { tp:0, fn:0, rows: [] };
            groups[g].rows.push(row);
            const a = String(row[oIdx]) === config.favorable, p = String(row[pIdx]) === config.favorable;
            if (a && p) groups[g].tp++; else if (a && !p) groups[g].fn++;
        }
        let totalTPR = 0, gCount = 0;
        for (const g of Object.values(groups)) { totalTPR += (g.tp + g.fn) > 0 ? g.tp / (g.tp + g.fn) : 0; gCount++; }
        const targetTPR = totalTPR / gCount;
        const newRows = rows.map(row => {
            const newRow = [...row]; const g = String(row[sIdx]), a = String(row[oIdx]) === config.favorable, p = String(row[pIdx]) === config.favorable;
            const gd = groups[g], curTPR = (gd.tp + gd.fn) > 0 ? gd.tp / (gd.tp + gd.fn) : 0;
            if (curTPR < targetTPR && a && !p && Math.random() < (targetTPR - curTPR) * 1.5) newRow[pIdx] = config.favorable;
            else if (curTPR > targetTPR + 0.05 && !a && p && Math.random() < (curTPR - targetTPR) * 0.5) newRow[pIdx] = findNonFav(rows, pIdx, config.favorable);
            return newRow;
        });
        return { headers, rows: newRows };
    }

    function mitigateRejectOption(data, config) {
        const { headers, rows } = data;
        const oIdx = headers.indexOf(config.outcome), pIdx = headers.indexOf(config.prediction), sIdx = headers.indexOf(config.sensitive);
        const newRows = rows.map(row => {
            const newRow = [...row]; const isP = String(row[sIdx]) === config.privileged;
            const a = String(row[oIdx]) === config.favorable, p = String(row[pIdx]) === config.favorable;
            if (a !== p) {
                if (!isP && !p && a && Math.random() < 0.7) newRow[pIdx] = config.favorable;
                else if (isP && p && !a && Math.random() < 0.3) newRow[pIdx] = findNonFav(rows, pIdx, config.favorable);
            }
            return newRow;
        });
        return { headers, rows: newRows };
    }

    function findNonFav(rows, pIdx, fav) { for (const r of rows) if (String(r[pIdx]) !== fav) return r[pIdx]; return '0'; }

    function applyMitigation(method, data, config) {
        switch (method) {
            case 'reweighting': return mitigateReweighting(data, config);
            case 'threshold': return mitigateThreshold(data, config);
            case 'reject-option': return mitigateRejectOption(data, config);
            default: return data;
        }
    }

    // ── Export mitigated dataset as CSV ──────────────────────────────
    function dataToCSV(data) {
        const { headers, rows } = data;
        let csv = headers.map(h => `"${h}"`).join(',') + '\n';
        for (const row of rows) csv += row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',') + '\n';
        return csv;
    }

    // ── Report Generation ────────────────────────────────────────────
    function generateReport(result, mitigated, config, name) {
        const m = result.metrics;
        const now = new Date().toISOString();
        let h = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Bias Audit — ${name}</title>
<style>body{font-family:'Inter',sans-serif;background:#0a0a14;color:#e0e0e8;padding:40px;max-width:900px;margin:0 auto;line-height:1.6}h1{font-size:2rem;background:linear-gradient(135deg,#6366f1,#a855f7);-webkit-background-clip:text;-webkit-text-fill-color:transparent}h2{color:#a855f7;border-bottom:1px solid rgba(255,255,255,.1);padding-bottom:8px;margin-top:32px}table{width:100%;border-collapse:collapse;margin:12px 0}th,td{padding:8px 12px;text-align:left;border-bottom:1px solid rgba(255,255,255,.06)}th{color:rgba(255,255,255,.5);font-size:.75rem;text-transform:uppercase;letter-spacing:.04em}.pass{color:#22c55e;font-weight:700}.fail{color:#ef4444;font-weight:700}.card{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);border-radius:12px;padding:16px;margin:10px 0}.score{font-size:3rem;font-weight:800;text-align:center;margin:16px 0}.meta{color:rgba(255,255,255,.4);font-size:.82rem}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:12px 0}.gcard{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);border-radius:8px;padding:12px;text-align:center}.gval{font-size:1.4rem;font-weight:800;color:#06b6d4}.glab{font-size:.7rem;color:rgba(255,255,255,.4);text-transform:uppercase}</style></head><body>
<h1>🔍 Bias Audit Report</h1>
<p class="meta">Dataset: <strong>${name}</strong> | ${now}<br>Rows: ${result.dataSize.rows} | Sensitive: ${config.sensitive} | Privileged: ${config.privileged}</p>
<h2>Model Performance</h2>
<div class="grid"><div class="gcard"><div class="gval">${(result.performance.accuracy*100).toFixed(1)}%</div><div class="glab">Accuracy</div></div>
<div class="gcard"><div class="gval">${(result.performance.precision*100).toFixed(1)}%</div><div class="glab">Precision</div></div>
<div class="gcard"><div class="gval">${(result.performance.recall*100).toFixed(1)}%</div><div class="glab">Recall</div></div>
<div class="gcard"><div class="gval">${(result.performance.f1*100).toFixed(1)}%</div><div class="glab">F1 Score</div></div></div>
<h2>Fairness Score</h2>
<div class="card"><div class="score" style="color:${result.fairnessScore>=70?'#22c55e':result.fairnessScore>=40?'#f59e0b':'#ef4444'}">${result.fairnessScore}/100</div>
<p style="text-align:center">${result.fairnessScore>=70?'Acceptable fairness.':result.fairnessScore>=40?'Moderate bias — mitigation recommended.':'Significant bias — do not deploy.'}</p></div>
<h2>Fairness Metrics</h2>
<table><thead><tr><th>Metric</th><th>Value</th><th>Threshold</th><th>Status</th></tr></thead><tbody>`;
        for (const [,mt] of Object.entries(m)) {
            const th = Array.isArray(mt.threshold) ? `${mt.threshold[0]}–${mt.threshold[1]}` : `±${mt.threshold}`;
            h += `<tr><td><strong>${mt.name}</strong></td><td>${mt.value.toFixed(4)}</td><td>${th}</td><td class="${mt.fair?'pass':'fail'}">${mt.fair?'PASS':'FAIL'}</td></tr>`;
        }
        h += `</tbody></table><h2>Per-Group</h2><table><thead><tr><th>Group</th><th>N</th><th>Base Rate</th><th>Sel Rate</th><th>TPR</th><th>FPR</th><th>Accuracy</th><th>F1</th></tr></thead><tbody>`;
        for (const [,g] of Object.entries(result.groupStats)) {
            h += `<tr><td>${g.label}${g.isPrivileged?' ⭐':''}</td><td>${g.total}</td><td>${(g.baseRate*100).toFixed(1)}%</td><td>${(g.selRate*100).toFixed(1)}%</td><td>${(g.tpr*100).toFixed(1)}%</td><td>${(g.fpr*100).toFixed(1)}%</td><td>${(g.accuracy*100).toFixed(1)}%</td><td>${(g.f1*100).toFixed(1)}%</td></tr>`;
        }
        h += '</tbody></table>';
        if (mitigated) {
            h += '<h2>Mitigation</h2><table><thead><tr><th>Metric</th><th>Before</th><th>After</th><th>Change</th></tr></thead><tbody>';
            for (const k of Object.keys(m)) {
                const b = m[k].value, a = mitigated.metrics[k].value, d = a - b;
                const better = k==='di' ? Math.abs(a-1)<Math.abs(b-1) : Math.abs(a)<Math.abs(b);
                h += `<tr><td>${m[k].name}</td><td>${b.toFixed(4)}</td><td>${a.toFixed(4)}</td><td class="${better?'pass':'fail'}">${d>=0?'+':''}${d.toFixed(4)}</td></tr>`;
            }
            h += '</tbody></table>';
        }
        h += `<h2>Recommendations</h2><div class="card"><ul>`;
        for (const [,mt] of Object.entries(m)) if (!mt.fair) h += `<li><strong>${mt.name}</strong> is outside threshold.</li>`;
        if (Object.values(m).every(mt=>mt.fair)) h += '<li>All metrics pass. Monitor for drift.</li>';
        h += `</ul></div><p class="meta" style="margin-top:32px;text-align:center">Generated by UnbiasedAI</p></body></html>`;
        return h;
    }

    function generateMetricsCSV(result) {
        let csv = 'Metric,Value,Threshold,Status\n';
        for (const [,m] of Object.entries(result.metrics)) {
            const th = Array.isArray(m.threshold)?`${m.threshold[0]}-${m.threshold[1]}`:`±${m.threshold}`;
            csv += `"${m.name}",${m.value.toFixed(6)},"${th}",${m.fair?'PASS':'FAIL'}\n`;
        }
        csv += '\nGroup,Count,Base Rate,Selection Rate,TPR,FPR,Accuracy,F1\n';
        for (const [,g] of Object.entries(result.groupStats))
            csv += `"${g.label}",${g.total},${g.baseRate.toFixed(4)},${g.selRate.toFixed(4)},${g.tpr.toFixed(4)},${g.fpr.toFixed(4)},${g.accuracy.toFixed(4)},${g.f1.toFixed(4)}\n`;
        return csv;
    }

    return { parseCSV, uniqueValues, profileData, autoDetectColumns, analyze, computeCorrelations, simulateThreshold, applyMitigation, dataToCSV, generateReport, generateMetricsCSV };
})();
