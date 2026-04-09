/* ====================================================================
   Sample Datasets — realistic synthetic data for bias detection demos
   ==================================================================== */

const SampleDatasets = (() => {
    'use strict';

    // Seeded pseudo-RNG for reproducibility
    function mulberry32(a) {
        return function () {
            a |= 0; a = a + 0x6D2B79F5 | 0;
            let t = Math.imul(a ^ a >>> 15, 1 | a);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }

    function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

    // ── Lending Decisions Dataset ────────────────────────────────────
    function generateLending(n = 2000) {
        const rng = mulberry32(42);
        const headers = ['applicant_id', 'gender', 'race', 'income', 'credit_score', 'debt_ratio', 'loan_amount', 'approved', 'model_prediction'];
        const rows = [];

        for (let i = 0; i < n; i++) {
            const gender = rng() < 0.5 ? 'Male' : 'Female';
            const race = pick(rng, ['White', 'Black', 'Hispanic', 'Asian']);
            const income = Math.round(25000 + rng() * 150000);
            let creditBase = 500 + Math.round(rng() * 350);
            // Introduce structural bias: lower credit scores for minorities
            if (race === 'Black') creditBase -= Math.round(rng() * 40);
            if (race === 'Hispanic') creditBase -= Math.round(rng() * 25);
            const credit_score = Math.max(300, Math.min(850, creditBase));
            const debt_ratio = +(0.05 + rng() * 0.55).toFixed(2);
            const loan_amount = Math.round(5000 + rng() * 95000);

            // True approval: based on financials
            const approvalScore = (credit_score - 300) / 550 * 0.5 + (income / 175000) * 0.3 + (1 - debt_ratio) * 0.2;
            const approved = approvalScore > 0.42 ? 1 : 0;

            // Model prediction: slightly biased against women and minorities
            let predScore = approvalScore;
            if (gender === 'Female') predScore -= 0.03 + rng() * 0.04;
            if (race === 'Black') predScore -= 0.05 + rng() * 0.05;
            if (race === 'Hispanic') predScore -= 0.02 + rng() * 0.03;
            // Add noise
            predScore += (rng() - 0.5) * 0.1;
            const prediction = predScore > 0.42 ? 1 : 0;

            rows.push([i + 1, gender, race, income, credit_score, debt_ratio, loan_amount, approved, prediction]);
        }
        return { headers, rows, name: 'Lending Decisions', 
                 defaults: { outcome: 'approved', prediction: 'model_prediction', sensitive: 'race', privileged: 'White', favorable: '1' }};
    }

    // ── Hiring Pipeline Dataset ──────────────────────────────────────
    function generateHiring(n = 1500) {
        const rng = mulberry32(123);
        const headers = ['candidate_id', 'gender', 'age_group', 'education', 'years_experience', 'skill_score', 'hired', 'model_prediction'];
        const rows = [];

        for (let i = 0; i < n; i++) {
            const gender = rng() < 0.48 ? 'Male' : 'Female';
            const age_group = pick(rng, ['18-30', '31-45', '46-60', '60+']);
            const education = pick(rng, ['High School', 'Bachelor', 'Master', 'PhD']);
            const yearsExp = Math.round(rng() * 30);
            let skillScore = Math.round(40 + rng() * 60);

            const eduBonus = { 'High School': 0, 'Bachelor': 10, 'Master': 18, 'PhD': 22 }[education];
            const hireScore = (skillScore + eduBonus) / 122 * 0.6 + (yearsExp / 30) * 0.4;
            const hired = hireScore > 0.45 ? 1 : 0;

            // Model: biased against older candidates and women
            let predScore = hireScore;
            if (gender === 'Female') predScore -= 0.04 + rng() * 0.03;
            if (age_group === '46-60') predScore -= 0.05 + rng() * 0.03;
            if (age_group === '60+') predScore -= 0.08 + rng() * 0.05;
            predScore += (rng() - 0.5) * 0.08;
            const prediction = predScore > 0.45 ? 1 : 0;

            rows.push([i + 1, gender, age_group, education, yearsExp, skillScore, hired, prediction]);
        }
        return { headers, rows, name: 'Hiring Pipeline',
                 defaults: { outcome: 'hired', prediction: 'model_prediction', sensitive: 'gender', privileged: 'Male', favorable: '1' }};
    }

    // ── Healthcare Risk Dataset ──────────────────────────────────────
    function generateHealthcare(n = 3000) {
        const rng = mulberry32(789);
        const headers = ['patient_id', 'race', 'income_bracket', 'age', 'bmi', 'chronic_conditions', 'high_risk', 'model_prediction'];
        const rows = [];

        for (let i = 0; i < n; i++) {
            const race = pick(rng, ['White', 'Black', 'Hispanic', 'Asian']);
            const income = pick(rng, ['Low', 'Medium', 'High']);
            const age = Math.round(18 + rng() * 72);
            const bmi = +(18 + rng() * 22).toFixed(1);
            const chronic = Math.round(rng() * 5);

            const riskScore = (age / 90) * 0.3 + (bmi / 40) * 0.2 + (chronic / 5) * 0.5;
            const highRisk = riskScore > 0.45 ? 1 : 0;

            // Model: under-predicts risk for Black and low-income patients
            let predScore = riskScore;
            if (race === 'Black') predScore -= 0.06 + rng() * 0.04;
            if (income === 'Low') predScore -= 0.04 + rng() * 0.03;
            predScore += (rng() - 0.5) * 0.08;
            const prediction = predScore > 0.45 ? 1 : 0;

            rows.push([i + 1, race, income, age, bmi, chronic, highRisk, prediction]);
        }
        return { headers, rows, name: 'Healthcare Risk',
                 defaults: { outcome: 'high_risk', prediction: 'model_prediction', sensitive: 'race', privileged: 'White', favorable: '1' }};
    }

    function get(name) {
        switch (name) {
            case 'lending': return generateLending();
            case 'hiring': return generateHiring();
            case 'healthcare': return generateHealthcare();
            default: return null;
        }
    }

    return { get };
})();
