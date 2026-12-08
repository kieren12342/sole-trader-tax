// Data Storage Manager
class DataStore {
    constructor() {
        this.raw = localStorage.getItem('soleTraderData');
        this.readOnly = false;
        this.data = this.loadData();
    }

    static empty() {
        return {mileage: [], expenses: [], income: [], paye: [], settings: {}};
    }

    static validate(data) {
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid backup object.');
        const numeric = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
        for (const [key,field] of [['income','amount'],['expenses','amount'],['mileage','miles']]) {
            if (!Array.isArray(data[key])) throw Error('Missing or invalid '+key+' ledger.');
            for (const entry of data[key]) {
                if (!entry || typeof entry !== 'object' || !numeric(entry[field]) || !Number.isSafeInteger(entry.id) || entry.id < 0 || typeof entry.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) throw Error('Invalid '+key+' record.');
                TaxAudit.taxYearOf(entry.date);
                if (key === 'mileage' && (!numeric(entry.start) || !numeric(entry.end) || entry.end < entry.start || (entry.fuel != null && !numeric(entry.fuel)) || (entry.mpg != null && !numeric(entry.mpg)))) throw Error('Invalid mileage record.');
            }
        }
        if (data.paye != null) {
            const arr = Array.isArray(data.paye) ? data.paye : [data.paye];
            for (const p of arr) {
                if (!p || typeof p !== 'object' || (Array.isArray(data.paye) && !/^\d{4}$/.test(String(p.taxYear)))) throw Error('Invalid PAYE record.');
                for (const k of ['grossIncome','taxPaid','niPaid']) if (p[k] != null && !numeric(p[k])) throw Error('Invalid PAYE amount.');
            }
        }
        if (data.taxAuditOptions != null && (typeof data.taxAuditOptions !== 'object' || Array.isArray(data.taxAuditOptions))) throw Error('Invalid tax options.');
        FilingCore.validate(data.filingV1);
        return data;
    }

    loadData() {
        if (this.raw === null) return DataStore.empty();
        try { return DataStore.validate(JSON.parse(this.raw)); }
        catch (e) {
            this.readOnly = true;
            this.loadError = 'Saved data could not be read safely: '+e.message+' Original data is untouched. Export the raw backup; editing is disabled.';
            return DataStore.empty();
        }
    }

    commit(next) {
        if (this.readOnly) throw Error(this.loadError);
        DataStore.validate(next);
        if (localStorage.getItem('soleTraderData') !== this.raw) throw Error('Saved data changed in another tab. Reload before making edits.');
        const raw = JSON.stringify(next);
        localStorage.setItem('soleTraderData', raw);
        this.raw = raw;
        this.data = next;
    }

    saveData() { this.commit(this.data); }

    addEntry(type, entry) {
        const ids = new Set(this.data[type].map(x=>x.id));
        let id = Date.now(); while (ids.has(id)) id++;
        this.commit({...this.data,[type]:[...this.data[type],{...entry,id}]});
    }
    addMileage(entry) { this.addEntry('mileage',entry); }
    addExpense(entry) { this.addEntry('expenses',entry); }
    addIncome(entry) { this.addEntry('income',entry); }

    deleteEntry(type, id) {
        if (!['mileage','expenses','income'].includes(type)) throw Error('Invalid entry type.');
        const matches = this.data[type].filter(item => item.id === id);
        if (matches.length !== 1) throw Error('Entry missing or duplicate ID; no records changed.');
        this.commit({...this.data,[type]:this.data[type].filter(item=>item.id!==id)});
    }

    updateEntry(type, id, updatedData) {
        if (!['mileage','expenses','income'].includes(type)) return false;
        const matches = this.data[type].filter(item=>item.id===id);
        if (matches.length !== 1) return false;
        this.commit({...this.data,[type]:this.data[type].map(item=>item.id===id?{...item,...updatedData,id}:item)});
        return true;
    }

    savePAYE(taxYear, payeData) {
        TaxAudit.taxRules(taxYear);
        let next = {...this.data};
        let entries;
        if (Array.isArray(next.paye)) entries = [...next.paye];
        else if (next.paye && typeof next.paye === 'object') throw Error('Assign the unlabelled legacy PAYE record to its verified year first.');
        else entries = [];
        const existing = entries.filter(p=>Number(p.taxYear)===taxYear);
        if (existing.length > 1) throw Error('Multiple PAYE totals for this year. Reconcile the records first.');
        // Preserve unknown existing record fields and every other year.
        next.paye = [...entries.filter(p=>Number(p.taxYear)!==taxYear),{...existing[0],...payeData,taxYear}];
        this.commit(next);
        return true;
    }

    assignLegacyPAYE(year) {
        TaxAudit.taxRules(year);
        const legacy=this.data.paye;
        if (!legacy || Array.isArray(legacy) || typeof legacy !== 'object') throw Error('No unlabelled legacy PAYE record.');
        if (!confirm('Assign the existing unlabelled PAYE record to '+year+'/'+String(year+1).slice(-2)+'? Its original values will be retained in a backup field.')) return false;
        this.commit({...this.data,legacyPayeBackup:this.data.legacyPayeBackup??legacy,paye:[{...legacy,taxYear:year}]});
        return true;
    }

    getPAYEForYear(taxYear) {
        return TaxUI.payeForYear(this.data,taxYear);
    }

    getEntry(type, id) {
        return this.data[type].find(item => item.id === id);
    }

    clearAll() {
        if (confirm('Delete ALL saved income, expenses, mileage, PAYE, tax settings, filing reviews and receipt attachments? Export a backup first. This cannot be undone.')) {
            this.commit({...this.data,mileage:[],expenses:[],income:[],paye:[],taxAuditOptions:{},legacyPayeBackup:null,filingV1:null});
            return true;
        }
        return false;
    }

    exportData() {
        const dataStr = this.raw ?? JSON.stringify(this.data, null, 2);
        const dataBlob = new Blob([dataStr], { type: 'application/json' });
        const url = URL.createObjectURL(dataBlob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `sole-trader-data-${localDateKey(new Date())}.json`;
        link.click();
        URL.revokeObjectURL(url);
    }

    importData(file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const imported = DataStore.validate(JSON.parse(e.target.result));
                if (!confirm('Import replaces the entire saved ledger. Export the existing data first. Continue?')) return;
                this.commit(imported);
                app._taxAuditLoadedYear = undefined;
                app.refreshPAYEForm();
                showToast('Data imported successfully!', 'success');
                app.renderAll();
            } catch (error) {
                showToast('Import rejected; existing data unchanged. '+error.message, 'error');
            }
        };
        reader.readAsText(file);
    }
}

// Utility Functions
function formatCurrency(amount) {
    return new Intl.NumberFormat('en-GB', {
        style: 'currency',
        currency: 'GBP'
    }).format(amount);
}

function formatDate(dateStr) {
    return new Date(dateStr).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
}

function showToast(message, type = 'info') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = `toast show ${type}`;
    setTimeout(() => {
        toast.className = 'toast';
    }, 3000);
}

function getDateRange(period, customDate = null, customEndDate = null) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    
    switch (period) {
        case 'custom':
            if (customDate && customEndDate) {
                const start = new Date(customDate);
                const end = new Date(customEndDate);
                end.setHours(23, 59, 59, 999);
                return { start, end };
            }
            return { start: today, end: now };
        case 'day':
            if (customDate) {
                const dayStart = new Date(customDate);
                const dayEnd = new Date(customDate);
                dayEnd.setHours(23, 59, 59, 999);
                return { start: dayStart, end: dayEnd };
            }
            return { start: today, end: now };
        case 'week':
            if (customDate) {
                const weekStart = new Date(customDate);
                weekStart.setDate(weekStart.getDate() - weekStart.getDay()); // Start of week (Sunday)
                const weekEnd = new Date(weekStart);
                weekEnd.setDate(weekStart.getDate() + 6); // End of week (Saturday)
                weekEnd.setHours(23, 59, 59, 999);
                return { start: weekStart, end: weekEnd };
            }
            const weekStart = new Date(today);
            weekStart.setDate(today.getDate() - today.getDay());
            return { start: weekStart, end: now };
        case 'month':
            if (customDate) {
                const monthStart = new Date(customDate.getFullYear(), customDate.getMonth(), 1);
                const monthEnd = new Date(customDate.getFullYear(), customDate.getMonth() + 1, 0);
                monthEnd.setHours(23, 59, 59, 999);
                return { start: monthStart, end: monthEnd };
            }
            const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
            return { start: monthStart, end: now };
        case 'year':
            // UK tax year (April 6 - April 5)
            const currentYear = now.getFullYear();
            const currentMonth = now.getMonth();
            let taxYearStart;
            if (currentMonth < 3 || (currentMonth === 3 && now.getDate() < 6)) {
                taxYearStart = new Date(currentYear - 1, 3, 6); // April 6 of previous year
            } else {
                taxYearStart = new Date(currentYear, 3, 6); // April 6 of current year
            }
            return { start: taxYearStart, end: now };
        default:
            return { start: today, end: now };
    }
}

function formatDateRange(start, end) {
    const options = { day: 'numeric', month: 'short', year: 'numeric' };
    const startStr = start.toLocaleDateString('en-GB', options);
    const endStr = end.toLocaleDateString('en-GB', options);
    
    if (startStr === endStr) {
        return startStr;
    }
    return `${startStr} - ${endStr}`;
}

function localDateKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function filterByDateRange(items, start, end) {
    const a=localDateKey(start),b=localDateKey(end);
    return items.filter(item=>item.date>=a&&item.date<=b);
}
function escapeHtml(value) {
    return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// Main Application Class
class SoleTraderApp {
    constructor() {
        this.store = new DataStore();
        this.currentPeriod = 'week';
        this.charts = {};
        this.selectedCustomDate = null;
        this.initializeApp();
    }

    getCurrentTaxYear() {
        const now = new Date();
        const currentMonth = now.getMonth();
        const currentYear = now.getFullYear();
        // UK tax year starts April 6
        if (currentMonth < 3 || (currentMonth === 3 && now.getDate() < 6)) {
            return currentYear - 1;
        }
        return currentYear;
    }

    initializeApp() {
        this.setupTabs();
        this.setupForms();
        this.setupDailyLog();
        this.setupPeriodButtons();
        this.setupTrendButtons();
        TaxUI.setup(this);
        this.setupDataManagement();
        FilingUI.setup(this);
        this.setupAutoCalculations();
        this.setupViewToggles();
        this.currentEditType = null;
        this.currentEditId = null;
        this.currentTrend = 'week';
        this.renderAll();
        this.setDefaultDates();
        this.initializeCharts();
        this.updateWeeklyChart();
        this.renderDailyLogForDate();
        if (this.store.readOnly) {
            document.getElementById("ta_storageWarning").textContent = this.store.loadError;
            document.getElementById("ta_storageWarning").hidden = false;
            document.querySelectorAll("input, select, button").forEach(el => { if (!el.matches(".tab-btn, #exportData, .period-btn, [data-trend]")) el.disabled = true; });
        }
    }

    setDefaultDates() {
        const today = localDateKey(new Date());
        const dailyLogDateEl = document.getElementById('dailyLogDate');
        
        if (dailyLogDateEl) {
            dailyLogDateEl.value = today;
            dailyLogDateEl.addEventListener('change', () => this.renderDailyLogForDate());
        }
    }

    setupTabs() {
        const tabBtns = document.querySelectorAll('.tab-btn');
        const tabContents = document.querySelectorAll('.tab-content');

        tabBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const targetTab = btn.dataset.tab;
                
                tabBtns.forEach(b => b.classList.remove('active'));
                tabContents.forEach(c => c.classList.remove('active'));
                
                btn.classList.add('active');
                document.getElementById(targetTab).classList.add('active');
                
                if (targetTab === 'filing') FilingUI.refresh(this);
                if (targetTab === 'reports') {
                    this.renderTaxCalculator();
                }
            });
        });
    }

    setupForms() {
        // Mileage Form - REMOVED (use Daily Log instead)
        // Expense Form - REMOVED (use Daily Log instead)
        // Income Form - REMOVED (use Daily Log instead)
    }

    setupPeriodButtons() {
        const periodBtns = document.querySelectorAll('.period-btn');
        periodBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                periodBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.currentPeriod = btn.dataset.period;
                this.selectedCustomDate = null; // Reset custom date when changing period
                
                // Show/hide custom date range inputs
                const customRangeDiv = document.getElementById('customDateRange');
                if (customRangeDiv) {
                    customRangeDiv.style.display = (btn.dataset.period === 'custom') ? 'block' : 'none';
                }
                
                this.renderPeriodStats();
            });
        });

        // Setup dropdown filters
        const dayFilter = document.getElementById('dayFilter');
        const weekFilter = document.getElementById('weekFilter');
        const monthFilter = document.getElementById('monthFilter');

        if (dayFilter) {
            dayFilter.addEventListener('change', (e) => {
                if (e.target.value) {
                    this.selectedCustomDate = new Date(e.target.value);
                    this.renderPeriodStats();
                }
            });
        }

        if (weekFilter) {
            weekFilter.addEventListener('change', (e) => {
                if (e.target.value) {
                    this.selectedCustomDate = new Date(e.target.value);
                    this.renderPeriodStats();
                }
            });
        }

        if (monthFilter) {
            monthFilter.addEventListener('change', (e) => {
                if (e.target.value) {
                    const [year, month] = e.target.value.split('-');
                    this.selectedCustomDate = new Date(parseInt(year), parseInt(month), 1);
                    this.renderPeriodStats();
                }
            });
        }

        // Populate dropdowns
        this.populatePeriodFilters();
    }

    populatePeriodFilters() {
        const dayFilter = document.getElementById('dayFilter');
        const weekFilter = document.getElementById('weekFilter');
        const monthFilter = document.getElementById('monthFilter');

        if (!dayFilter || !weekFilter || !monthFilter) return;

        // Get all unique dates from data
        const allDates = new Set();
        [...this.store.data.income, ...this.store.data.expenses, ...this.store.data.mileage]
            .forEach(item => allDates.add(item.date));

        const sortedDates = Array.from(allDates).sort().reverse();

        // Populate day filter
        dayFilter.innerHTML = '<option value="">Select a day...</option>' + 
            sortedDates.map(date => {
                const d = new Date(date);
                const formatted = d.toLocaleDateString('en-GB', { 
                    day: 'numeric', 
                    month: 'short', 
                    year: 'numeric' 
                });
                return `<option value="${date}">${formatted}</option>`;
            }).join('');

        // Populate week filter with unique weeks
        const weeksSet = new Set();
        sortedDates.forEach(date => {
            const d = new Date(date);
            const weekStart = new Date(d);
            weekStart.setDate(d.getDate() - d.getDay()); // Start of week (Sunday)
            const weekKey = weekStart.toISOString().split('T')[0];
            weeksSet.add(weekKey);
        });

        const sortedWeeks = Array.from(weeksSet).sort().reverse();

        weekFilter.innerHTML = '<option value="">Select a week...</option>' +
            sortedWeeks.map(weekKey => {
                const weekStart = new Date(weekKey);
                const weekEnd = new Date(weekStart);
                weekEnd.setDate(weekStart.getDate() + 6);
                const formatted = `${weekStart.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} - ${weekEnd.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
                return `<option value="${weekKey}">${formatted}</option>`;
            }).join('');

        // Populate month filter with unique months
        const monthsSet = new Set();
        sortedDates.forEach(date => {
            const d = new Date(date);
            const monthKey = `${d.getFullYear()}-${d.getMonth()}`;
            monthsSet.add(monthKey);
        });

        const sortedMonths = Array.from(monthsSet).sort((a, b) => {
            const [yearA, monthA] = a.split('-').map(Number);
            const [yearB, monthB] = b.split('-').map(Number);
            return yearB - yearA || monthB - monthA;
        });

        monthFilter.innerHTML = '<option value="">Select a month...</option>' +
            sortedMonths.map(monthKey => {
                const [year, month] = monthKey.split('-').map(Number);
                const d = new Date(year, month, 1);
                const formatted = d.toLocaleDateString('en-GB', { 
                    month: 'long', 
                    year: 'numeric' 
                });
                return `<option value="${year}-${month}">${formatted}</option>`;
            }).join('');
    }

    setupTrendButtons() {
        const trendBtns = document.querySelectorAll('[data-trend]');
        trendBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                trendBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.currentTrend = btn.dataset.trend;
                this.updateTrendChart();
            });
        });
    }

    setupDataManagement() {
        document.getElementById('exportData').addEventListener('click', () => {
            this.store.exportData();
            showToast('Data exported!', 'success');
        });

        document.getElementById('importData').addEventListener('click', () => {
            document.getElementById('importFile').click();
        });

        document.getElementById('importFile').addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                this.store.importData(file);
            }
        });

        document.getElementById('clearData').addEventListener('click', () => {
            let cleared;
            try { cleared=this.store.clearAll(); } catch(e) { showToast(e.message,"error"); return; }
            if (cleared) {
                this._taxAuditLoadedYear = undefined; this.refreshPAYEForm();
                showToast('All data cleared!', 'success');
                this.renderAll();
            }
        });

        // Tax year selector
        const taxYearSelect = document.getElementById('taxYear');
        if (taxYearSelect) {
            taxYearSelect.addEventListener('change', (e) => {
                this.selectedTaxYear = parseInt(e.target.value);
                this.renderTaxCalculator();
            });
        }

        // PAYE data comes from the selected year, not a mutable shared default.
        const savePAYE = document.getElementById('savePAYE');
        if (savePAYE) savePAYE.addEventListener('click', () => {
            try {
                const taxYear = Number(document.getElementById('payeTaxYear').value);
                const payeData = {};
                for (const [key,id] of [['grossIncome','payeGrossIncome'],['taxPaid','payeTaxPaid'],['niPaid','payeNIPaid']]) {
                    const input = document.getElementById(id);
                    if (input.value === '' || !input.checkValidity() || Number(input.value)<0) throw Error('Enter a non-negative PAYE amount in each field (zero if none).');
                    payeData[key] = Number(input.value);
                }
                if (!this.store.savePAYE(taxYear,payeData)) return;
                this._taxAuditLoadedYear = undefined;
                showToast('PAYE details saved for '+taxYear+'/'+String(taxYear+1).slice(-2), 'success');
                this.refreshPAYEForm();this.renderAll();
            } catch (e) { showToast(e.message,'error'); }
        });
        document.getElementById('ta_assignLegacy').addEventListener('click',()=>{
            try {
                const y=Number(document.getElementById('payeTaxYear').value);
                if(this.store.assignLegacyPAYE(y)){this._taxAuditLoadedYear=undefined;this.refreshPAYEForm();this.renderAll();}
            } catch(e){showToast(e.message,'error');}
        });
        const payeTaxYearSelect = document.getElementById('payeTaxYear');
        if (payeTaxYearSelect) {
            payeTaxYearSelect.value = [2023,2024,2025,2026].includes(this.getCurrentTaxYear()) ? this.getCurrentTaxYear() : '';
            payeTaxYearSelect.addEventListener('change', () => this.refreshPAYEForm());
        }
        this.refreshPAYEForm();

        // Custom date range
        const applyCustomRange = document.getElementById('applyCustomRange');
        if (applyCustomRange) {
            applyCustomRange.addEventListener('click', () => {
                const startDate = document.getElementById('customStartDate').value;
                const endDate = document.getElementById('customEndDate').value;
                if (startDate && endDate) {
                    this.customStartDate = startDate;
                    this.customEndDate = endDate;
                    this.renderPeriodStats();
                } else {
                    showToast('Please select both start and end dates', 'error');
                }
            });
        }

        // Daily overview toggle
        const toggleBtn = document.getElementById('toggleDailyOverview');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => {
                const table = document.getElementById('dailyOverviewTable');
                const card = document.getElementById('dailyOverviewTableCard');
                if (table.style.display === 'none') {
                    table.style.display = 'block';
                    toggleBtn.textContent = 'Hide This View';
                    card.querySelector('p').style.display = 'block';
                } else {
                    table.style.display = 'none';
                    toggleBtn.textContent = 'Show This View';
                    card.querySelector('p').style.display = 'none';
                }
            });
        }
    }

    refreshPAYEForm() {
        const selector=document.getElementById('payeTaxYear');
        if (!selector) return;
        try {
            const p=this.store.getPAYEForYear(Number(selector.value));
            for (const [key,id] of [['grossIncome','payeGrossIncome'],['taxPaid','payeTaxPaid'],['niPaid','payeNIPaid']]) document.getElementById(id).value=p[key]??'';
            document.getElementById('ta_payeWarning').textContent=p.legacyUnassigned?'Unlabelled legacy PAYE: '+JSON.stringify(this.store.data.paye)+'. Select its verified year, then assign it. No existing data has changed.':'';
            document.getElementById('ta_assignLegacy').hidden=!p.legacyUnassigned;
            document.getElementById('savePAYE').disabled=!!p.legacyUnassigned||this.store.readOnly;
        } catch(e) { document.getElementById('ta_payeWarning').textContent=e.message; }
    }

    setupAutoCalculations() {
        // Auto-calculations removed - all entry done via Daily Log
    }

    renderAll() {
        this.renderDashboard();
        this.renderMileage();
        this.renderExpenses();
        this.renderIncome();
        this.renderPeriodStats();
        this.renderTaxCalculator();
        this.updateWeeklyChart();
    }

    initializeCharts() {
        // Initialize weekly trend chart
        const ctx = document.getElementById('weeklyChart');
        if (ctx && typeof Chart === "function") {
            this.charts.weekly = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: [],
                    datasets: [{
                        label: 'Net Profit',
                        data: [],
                        borderColor: '#4F46E5',
                        backgroundColor: 'rgba(79, 70, 229, 0.1)',
                        tension: 0.4,
                        fill: true
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: true,
                    plugins: {
                        legend: { display: false }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            ticks: {
                                callback: (value) => '£' + value
                            }
                        }
                    }
                }
            });
        }
    }

    updateWeeklyChart() {
        this.updateTrendChart();
    }

    updateTrendChart() {
        if (!this.charts.weekly) return;

        const labels = [];
        const profits = [];
        
        // Find earliest entry date
        const allDates = [
            ...this.store.data.income.map(i => i.date),
            ...this.store.data.expenses.map(e => e.date),
            ...this.store.data.mileage.map(m => m.date)
        ];
        
        if (allDates.length === 0) {
            this.charts.weekly.data.labels = [];
            this.charts.weekly.data.datasets[0].data = [];
            this.charts.weekly.update();
            return;
        }
        
        const earliestDate = new Date(Math.min(...allDates.map(d => new Date(d).getTime())));
        const now = new Date();
        
        if (this.currentTrend === 'week') {
            // Show all weeks from earliest to now
            const currentDate = new Date(earliestDate);
            currentDate.setDate(currentDate.getDate() - currentDate.getDay()); // Start of week
            
            while (currentDate <= now) {
                const weekStart = new Date(currentDate);
                const weekEnd = new Date(currentDate);
                weekEnd.setDate(weekEnd.getDate() + 6);
                
                const weekIncome = this.store.data.income
                    .filter(item => {
                        const d = new Date(item.date);
                        return d >= weekStart && d <= weekEnd;
                    })
                    .reduce((sum, item) => sum + item.amount, 0);
                
                const weekExpenses = this.store.data.expenses
                    .filter(item => {
                        const d = new Date(item.date);
                        return d >= weekStart && d <= weekEnd;
                    })
                    .reduce((sum, item) => sum + item.amount, 0);
                
                labels.push(weekStart.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
                profits.push(weekIncome - weekExpenses);
                
                currentDate.setDate(currentDate.getDate() + 7);
            }
        } else if (this.currentTrend === 'month') {
            // Show all months from earliest to now
            const currentDate = new Date(earliestDate.getFullYear(), earliestDate.getMonth(), 1);
            
            while (currentDate <= now) {
                const year = currentDate.getFullYear();
                const month = currentDate.getMonth();
                
                const monthIncome = this.store.data.income
                    .filter(item => {
                        const itemDate = new Date(item.date);
                        return itemDate.getFullYear() === year && itemDate.getMonth() === month;
                    })
                    .reduce((sum, item) => sum + item.amount, 0);
                
                const monthExpenses = this.store.data.expenses
                    .filter(item => {
                        const itemDate = new Date(item.date);
                        return itemDate.getFullYear() === year && itemDate.getMonth() === month;
                    })
                    .reduce((sum, item) => sum + item.amount, 0);
                
                labels.push(currentDate.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }));
                profits.push(monthIncome - monthExpenses);
                
                currentDate.setMonth(currentDate.getMonth() + 1);
            }
        } else if (this.currentTrend === 'year') {
            // Show all years from earliest to now - UK tax year aggregates
            const startYear = TaxAudit.taxYearOf(earliestDate);
            const endYear = TaxAudit.taxYearOf(now);
            
            for (let year = startYear; year <= endYear; year++) {
                // UK tax year: April 6th to April 5th
                const taxYearStart = new Date(year, 3, 6); // April 6
                const taxYearEnd = new Date(year + 1, 3, 5, 23, 59, 59, 999); // April 5 next year
                
                const yearIncome = this.store.data.income
                    .filter(item => {
                        const itemDate = new Date(item.date);
                        return item.date >= localDateKey(taxYearStart) && item.date <= localDateKey(taxYearEnd);
                    })
                    .reduce((sum, item) => sum + item.amount, 0);
                
                const yearExpenses = this.store.data.expenses
                    .filter(item => {
                        const itemDate = new Date(item.date);
                        return item.date >= localDateKey(taxYearStart) && item.date <= localDateKey(taxYearEnd);
                    })
                    .reduce((sum, item) => sum + item.amount, 0);
                
                labels.push(`${year}/${String(year + 1).slice(-2)}`);
                profits.push(yearIncome - yearExpenses);
            }
        }

        this.charts.weekly.data.labels = labels;
        this.charts.weekly.data.datasets[0].data = profits;
        this.charts.weekly.update();
    }

    renderDashboard() {
        const today = new Date();
        const todayStr = localDateKey(today);
        
        const todayIncome = this.store.data.income
            .filter(i => i.date === todayStr)
            .reduce((sum, i) => sum + i.amount, 0);
        
        const todayExpenses = this.store.data.expenses
            .filter(e => e.date === todayStr)
            .reduce((sum, e) => sum + e.amount, 0);
        
        const todayMiles = this.store.data.mileage
            .filter(m => m.date === todayStr)
            .reduce((sum, m) => sum + m.miles, 0);
        
        const todayNet = todayIncome - todayExpenses;

        // Get yesterday's net for comparison
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);
        const yesterdayStr = localDateKey(yesterday);
        
        const yesterdayIncome = this.store.data.income
            .filter(i => i.date === yesterdayStr)
            .reduce((sum, i) => sum + i.amount, 0);
        
        const yesterdayExpenses = this.store.data.expenses
            .filter(e => e.date === yesterdayStr)
            .reduce((sum, e) => sum + e.amount, 0);
        
        const yesterdayNet = yesterdayIncome - yesterdayExpenses;
        const change = todayNet - yesterdayNet;
        
        // Update today's change indicator
        const changeEl = document.getElementById('todayChange');
        if (changeEl) {
            if (change > 0) {
                changeEl.textContent = `↑ ${formatCurrency(change)} vs yesterday`;
                changeEl.style.color = '#10B981';
            } else if (change < 0) {
                changeEl.textContent = `↓ ${formatCurrency(Math.abs(change))} vs yesterday`;
                changeEl.style.color = '#EF4444';
            } else {
                changeEl.textContent = 'Same as yesterday';
                changeEl.style.color = '#6B7280';
            }
        }

        document.getElementById('dashIncome').textContent = formatCurrency(todayIncome);
        document.getElementById('dashExpenses').textContent = formatCurrency(todayExpenses);
        document.getElementById('dashNet').textContent = formatCurrency(todayNet);
        document.getElementById('dashMiles').textContent = Math.round(todayMiles);
        
        TaxUI.dashboard(this);
    }

    renderPeriodStats() {
        let range;
        if (this.currentPeriod === 'custom' && this.customStartDate && this.customEndDate) {
            range = getDateRange('custom', this.customStartDate, this.customEndDate);
        } else {
            range = getDateRange(this.currentPeriod, this.selectedCustomDate);
        }
        
        const periodIncome = filterByDateRange(this.store.data.income, range.start, range.end);
        const periodExpenses = filterByDateRange(this.store.data.expenses, range.start, range.end);
        const periodMileage = filterByDateRange(this.store.data.mileage, range.start, range.end);

        const totalIncome = periodIncome.reduce((sum, i) => sum + i.amount, 0);
        const totalExpenses = periodExpenses.reduce((sum, e) => sum + e.amount, 0);
        const totalFuelCost = periodExpenses.filter(e => e.category === 'fuel').reduce((sum, e) => sum + e.amount, 0);
        const totalMiles = periodMileage.reduce((sum, m) => sum + m.miles, 0);
        
        TaxUI.period(this, range, totalIncome, totalExpenses);

        // Update date range display
        const dateRangeEl = document.getElementById('periodDateRange');
        if (dateRangeEl) {
            dateRangeEl.textContent = formatDateRange(range.start, range.end);
        }

        // Show/hide appropriate filters
        const periodFilters = document.getElementById('periodFilters');
        const dayFilter = document.getElementById('dayFilter');
        const weekFilter = document.getElementById('weekFilter');
        const monthFilter = document.getElementById('monthFilter');

        if (periodFilters && dayFilter && weekFilter && monthFilter) {
            if (this.currentPeriod === 'day') {
                periodFilters.style.display = 'block';
                dayFilter.style.display = 'inline-block';
                weekFilter.style.display = 'none';
                monthFilter.style.display = 'none';
            } else if (this.currentPeriod === 'week') {
                periodFilters.style.display = 'block';
                dayFilter.style.display = 'none';
                weekFilter.style.display = 'inline-block';
                monthFilter.style.display = 'none';
            } else if (this.currentPeriod === 'month') {
                periodFilters.style.display = 'block';
                dayFilter.style.display = 'none';
                weekFilter.style.display = 'none';
                monthFilter.style.display = 'inline-block';
            } else {
                periodFilters.style.display = 'none';
            }
        }
    }

    renderMileage() {
        TaxUI.mileage(this);

        // Render list
        const list = document.getElementById('mileageList');
        if (!list) return;
        
        if (this.store.data.mileage.length === 0) {
            list.innerHTML = '<div class="empty-state"><div class="empty-state-icon">🚗</div><p>No mileage entries yet</p></div>';
            return;
        }

        const sorted = [...this.store.data.mileage].sort((a, b) => new Date(b.date) - new Date(a.date));
        list.innerHTML = sorted.slice(0, 10).map(entry => `
            <div class="entry-item">
                <div class="entry-info">
                    <div class="entry-title">${entry.miles.toFixed(1)} miles ${entry.mpg > 0 ? `@ ${entry.mpg.toFixed(1)} MPG` : ''}</div>
                    <div class="entry-meta">${formatDate(entry.date)} • ${entry.start} → ${entry.end}</div>
                </div>
                <button class="entry-delete" onclick="app.deleteEntry('mileage', ${entry.id})">×</button>
            </div>
        `).join('');
    }

    renderExpenses() {
        // Calculate total expenses for the tax year
        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth();
        let taxYearStart;
        if (currentMonth < 3 || (currentMonth === 3 && now.getDate() < 6)) {
            taxYearStart = new Date(currentYear - 1, 3, 6);
        } else {
            taxYearStart = new Date(currentYear, 3, 6);
        }
        
        const yearExpenses = filterByDateRange(this.store.data.expenses, taxYearStart, now)
            .reduce((sum, e) => sum + e.amount, 0);
        
        const totalExpensesEl = document.getElementById('totalExpenses');
        if (totalExpensesEl) totalExpensesEl.textContent = formatCurrency(yearExpenses);
        
        // Breakdown by category
        const breakdown = Object.create(null);
        this.store.data.expenses.forEach(e => {
            breakdown[e.category] = (breakdown[e.category] || 0) + e.amount;
        });

        const categoryNames = {
            fuel: '⛽ Fuel',
            food: '🍔 Food',
            vehicle_maintenance: '🔧 Vehicle Maintenance',
            tools: '🛠️ Tools',
            clothes: '👔 Work Clothes',
            insurance: '🛡️ Insurance',
            phone: '📱 Phone/Internet',
            office: '🏢 Office Supplies',
            other: '📦 Other'
        };

        const breakdownList = document.getElementById('expenseBreakdown');
        if (!breakdownList) return;
        
        if (Object.keys(breakdown).length === 0) {
            breakdownList.innerHTML = '<div class="empty-state"><div class="empty-state-icon">💰</div><p>No expenses yet</p></div>';
        } else {
            breakdownList.innerHTML = Object.entries(breakdown)
                .sort((a, b) => b[1] - a[1])
                .map(([cat, amount]) => `
                    <div class="breakdown-item">
                        <span class="breakdown-category">${escapeHtml(categoryNames[cat] || cat)}</span>
                        <span class="breakdown-amount">${formatCurrency(amount)}</span>
                    </div>
                `).join('');
        }

        // Render list
        const list = document.getElementById('expenseList');
        if (!list) return;
        
        if (this.store.data.expenses.length === 0) {
            list.innerHTML = '<div class="empty-state"><div class="empty-state-icon">💳</div><p>No expenses yet</p></div>';
            return;
        }

        const sorted = [...this.store.data.expenses].sort((a, b) => new Date(b.date) - new Date(a.date));
        list.innerHTML = sorted.slice(0, 10).map(entry => `
            <div class="entry-item expense-entry">
                <div class="entry-info">
                    <div class="entry-title">${escapeHtml(entry.description)}</div>
                    <div class="entry-meta">${formatDate(entry.date)} • ${escapeHtml(categoryNames[entry.category])}</div>
                </div>
                <span class="entry-amount expense">${formatCurrency(entry.amount)}</span>
                <button class="entry-delete" onclick="app.deleteEntry('expenses', ${entry.id})">×</button>
            </div>
        `).join('');
    }

    renderIncome() {
        const today = localDateKey(new Date());
        const todayIncome = this.store.data.income
            .filter(i => i.date === today)
            .reduce((sum, i) => sum + i.amount, 0);
        
        const todayExpenses = this.store.data.expenses
            .filter(e => e.date === today)
            .reduce((sum, e) => sum + e.amount, 0);

        const netDailyWage = todayIncome - todayExpenses;

        document.getElementById('todayIncome').textContent = formatCurrency(todayIncome);
        document.getElementById('todayExpenses').textContent = formatCurrency(todayExpenses);
        document.getElementById('netDailyWage').textContent = formatCurrency(netDailyWage);

        // Income breakdown by source (description)
        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth();
        let taxYearStart;
        if (currentMonth < 3 || (currentMonth === 3 && now.getDate() < 6)) {
            taxYearStart = new Date(currentYear - 1, 3, 6);
        } else {
            taxYearStart = new Date(currentYear, 3, 6);
        }
        
        const yearIncomeEntries = filterByDateRange(this.store.data.income, taxYearStart, now);
        const sourceBreakdown = Object.create(null);
        yearIncomeEntries.forEach(income => {
            const source = income.description || 'Other';
            sourceBreakdown[source] = (sourceBreakdown[source] || 0) + income.amount;
        });

        const breakdownList = document.getElementById('incomeBreakdown');
        if (breakdownList) {
            if (Object.keys(sourceBreakdown).length === 0) {
                breakdownList.innerHTML = '<div class="empty-state"><div class="empty-state-icon">💰</div><p>No income yet</p></div>';
            } else {
                breakdownList.innerHTML = Object.entries(sourceBreakdown)
                    .sort((a, b) => b[1] - a[1])
                    .map(([source, amount]) => `
                        <div class="breakdown-item">
                            <span class="breakdown-category">💼 ${escapeHtml(source)}</span>
                            <span class="breakdown-amount">${formatCurrency(amount)}</span>
                        </div>
                    `).join('');
            }
        }

        // Render list
        const list = document.getElementById('incomeList');
        if (!list) return;
        
        if (this.store.data.income.length === 0) {
            list.innerHTML = '<div class="empty-state"><div class="empty-state-icon">💵</div><p>No income yet</p></div>';
            return;
        }

        const sorted = [...this.store.data.income].sort((a, b) => new Date(b.date) - new Date(a.date));
        list.innerHTML = sorted.slice(0, 10).map(entry => `
            <div class="entry-item income-entry">
                <div class="entry-info">
                    <div class="entry-title">${escapeHtml(entry.description)}</div>
                    <div class="entry-meta">${formatDate(entry.date)}</div>
                </div>
                <span class="entry-amount income">${formatCurrency(entry.amount)}</span>
                <button class="entry-delete" onclick="app.deleteEntry('income', ${entry.id})">×</button>
            </div>
        `).join('');
    }

    renderTaxCalculator() {
        TaxUI.report(this);
    }

    // === DAILY LOG SYSTEM ===
    setupDailyLog() {
        // Daily Income Form
        const dailyIncomeForm = document.getElementById('dailyIncomeForm');
        if (dailyIncomeForm) {
            dailyIncomeForm.addEventListener('submit', (e) => {
                e.preventDefault();
                const date = document.getElementById('dailyLogDate').value;
                const amount = parseFloat(document.getElementById('dailyIncomeAmount').value);
                const description = document.getElementById('dailyIncomeDesc').value;

                try { this.store.addIncome({ amount, description, date }); } catch(e) { showToast(e.message,"error"); return; }
                showToast('Income added!', 'success');
                e.target.reset();
                this.renderDailyLogForDate();
                this.renderAll();
            });
        }

        // Daily Expense Form
        const dailyExpenseForm = document.getElementById('dailyExpenseForm');
        if (dailyExpenseForm) {
            dailyExpenseForm.addEventListener('submit', (e) => {
                e.preventDefault();
                const date = document.getElementById('dailyLogDate').value;
                const category = document.getElementById('dailyExpenseCategory').value;
                const amount = parseFloat(document.getElementById('dailyExpenseAmount').value);
                const description = document.getElementById('dailyExpenseDesc').value;

                try { this.store.addExpense({ category, amount, description, date, recurring: false }); } catch(e) { showToast(e.message,"error"); return; }
                showToast('Expense added!', 'success');
                e.target.reset();
                this.renderDailyLogForDate();
                this.renderAll();
            });
        }

        // Daily Mileage Form
        const dailyMileageForm = document.getElementById('dailyMileageForm');
        if (dailyMileageForm) {
            // Auto-calculate on input
            const startInput = document.getElementById('dailyStartOdo');
            const endInput = document.getElementById('dailyEndOdo');
            const fuelInput = document.getElementById('dailyFuel');
            const fullTankCheck = document.getElementById('dailyFullTank');

            const updateCalc = () => {
                const start = parseFloat(startInput?.value) || 0;
                const end = parseFloat(endInput?.value) || 0;
                const fuel = parseFloat(fuelInput?.value) || 0;

                const miles = Math.max(0, end - start);
                const milesEl = document.getElementById('dailyMilesCalc');
                if (milesEl) milesEl.textContent = miles.toFixed(1);

                const mpgEl = document.getElementById('dailyMPGCalc');
                if (mpgEl) {
                    if (fuel > 0 && miles > 0) {
                        const mpg = (miles * 4.54609) / fuel;
                        mpgEl.textContent = mpg.toFixed(1);
                    } else {
                        mpgEl.textContent = '-';
                    }
                }
            };

            if (startInput) startInput.addEventListener('input', updateCalc);
            if (endInput) endInput.addEventListener('input', updateCalc);
            if (fuelInput) fuelInput.addEventListener('input', updateCalc);

            dailyMileageForm.addEventListener('submit', (e) => {
                e.preventDefault();
                const date = document.getElementById('dailyLogDate').value;
                const start = parseFloat(startInput.value);
                const end = parseFloat(endInput.value);
                const fuel = parseFloat(fuelInput.value) || 0;

                if (end <= start) {
                    showToast('End odometer must be greater than start', 'error');
                    return;
                }

                const miles = end - start;
                const mpg = (fuel > 0 && miles > 0) ? (miles * 4.54609) / fuel : 0;

                try { this.store.addMileage({ start, end, fuel, miles, mpg, date, fullTank: false }); } catch(e) { showToast(e.message,"error"); return; }
                showToast('Mileage added!', 'success');
                e.target.reset();
                updateCalc();
                this.renderDailyLogForDate();
                this.renderAll();
            });
        }

        this.renderDailyLogForDate();
    }

    renderDailyLogForDate() {
        const dateInput = document.getElementById('dailyLogDate');
        if (!dateInput) return;

        const selectedDate = dateInput.value;
        
        const displayDate = new Date(selectedDate).toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'long',
            year: 'numeric'
        });
        const dateDisplayEl = document.getElementById('dailyLogDateDisplay');
        if (dateDisplayEl) dateDisplayEl.textContent = displayDate;

        const dayIncome = this.store.data.income.filter(i => i.date === selectedDate);
        const dayExpenses = this.store.data.expenses.filter(e => e.date === selectedDate);
        const dayMileage = this.store.data.mileage.filter(m => m.date === selectedDate);

        const categoryNames = {
            fuel: '⛽ Fuel',
            food: '🍔 Food',
            vehicle_maintenance: '🔧 Vehicle Maintenance',
            tools: '🛠️ Tools',
            clothes: '👔 Work Clothes',
            insurance: '🛡️ Insurance',
            phone: '📱 Phone/Internet',
            office: '🏢 Office Supplies',
            other: '📦 Other'
        };

        // Render income
        const incomeContainer = document.getElementById('dailyIncomeEntries');
        if (incomeContainer) {
            incomeContainer.innerHTML = dayIncome.length === 0 
                ? '<div style="color: #9CA3AF; font-size: 0.875rem; padding: 0.5rem;">No income entries</div>'
                : dayIncome.map(entry => `
                    <div class="daily-entry-item income-type">
                        <div class="daily-entry-info"><div>${escapeHtml(entry.description)}</div></div>
                        <span class="daily-entry-amount income">${formatCurrency(entry.amount)}</span>
                        <div class="daily-entry-actions">
                            <button class="icon-btn edit" onclick="app.openEditModal('income', ${entry.id})" title="Edit">✎</button>
                            <button class="icon-btn delete" onclick="app.deleteEntry('income', ${entry.id})" title="Delete">×</button>
                        </div>
                    </div>
                `).join('');
        }

        // Render expenses
        const expenseContainer = document.getElementById('dailyExpenseEntries');
        if (expenseContainer) {
            expenseContainer.innerHTML = dayExpenses.length === 0
                ? '<div style="color: #9CA3AF; font-size: 0.875rem; padding: 0.5rem;">No expense entries</div>'
                : dayExpenses.map(entry => `
                    <div class="daily-entry-item expense-type">
                        <div class="daily-entry-info">
                            <div>${escapeHtml(entry.description)}</div>
                            <div style="font-size: 0.75rem; color: #6B7280;">${escapeHtml(categoryNames[entry.category])}</div>
                        </div>
                        <span class="daily-entry-amount expense">${formatCurrency(entry.amount)}</span>
                        <div class="daily-entry-actions">
                            <button class="icon-btn edit" onclick="app.openEditModal('expenses', ${entry.id})" title="Edit">✎</button>
                            <button class="icon-btn delete" onclick="app.deleteEntry('expenses', ${entry.id})" title="Delete">×</button>
                        </div>
                    </div>
                `).join('');
        }

        // Render mileage
        const mileageContainer = document.getElementById('dailyMileageEntry');
        if (mileageContainer) {
            mileageContainer.innerHTML = dayMileage.length === 0
                ? '<div style="color: #9CA3AF; font-size: 0.875rem; padding: 0.5rem;">No mileage entry</div>'
                : dayMileage.map(entry => `
                    <div class="daily-entry-item">
                        <div class="daily-entry-info">
                            <div>${entry.miles.toFixed(1)} miles</div>
                            <div style="font-size: 0.75rem; color: #6B7280;">${entry.start} → ${entry.end} ${entry.mpg > 0 ? `• ${entry.mpg.toFixed(1)} MPG` : ''}</div>
                        </div>
                        <div class="daily-entry-actions">
                            <button class="icon-btn edit" onclick="app.openEditModal('mileage', ${entry.id})" title="Edit">✎</button>
                            <button class="icon-btn delete" onclick="app.deleteEntry('mileage', ${entry.id})" title="Delete">×</button>
                        </div>
                    </div>
                `).join('');
        }

        // Summary
        const totalIncome = dayIncome.reduce((sum, i) => sum + i.amount, 0);
        const totalExpenses = dayExpenses.reduce((sum, e) => sum + e.amount, 0);
        const totalMiles = dayMileage.reduce((sum, m) => sum + m.miles, 0);

        const elements = {
            'dailyTotalIncome': formatCurrency(totalIncome),
            'dailyTotalExpenses': formatCurrency(totalExpenses),
            'dailyNetProfit': formatCurrency(totalIncome - totalExpenses),
            'dailyTotalMiles': Math.round(totalMiles).toString()
        };

        Object.entries(elements).forEach(([id, value]) => {
            const el = document.getElementById(id);
            if (el) el.textContent = value;
        });

        // Render Daily Overview Table
        this.renderDailyOverviewTable();
    }

    renderDailyOverviewTable() {
        const tableContainer = document.getElementById('dailyOverviewTable');
        if (!tableContainer) return;

        // Get all unique dates
        const allDates = new Set();
        [...this.store.data.income, ...this.store.data.expenses, ...this.store.data.mileage]
            .forEach(item => allDates.add(item.date));

        if (allDates.size === 0) {
            tableContainer.innerHTML = '<div class="empty-state"><div class="empty-state-icon">📊</div><p>No data to display yet</p></div>';
            return;
        }

        const sortedDates = Array.from(allDates).sort().reverse();

        // Build table rows
        const rows = sortedDates.map(date => {
            const dayIncome = this.store.data.income.filter(i => i.date === date);
            const dayExpenses = this.store.data.expenses.filter(e => e.date === date);
            const dayMileage = this.store.data.mileage.filter(m => m.date === date);

            const totalIncome = dayIncome.reduce((sum, i) => sum + i.amount, 0);
            const fuelCost = dayExpenses.filter(e => e.category === 'fuel').reduce((sum, e) => sum + e.amount, 0);
            const mealCost = dayExpenses.filter(e => e.category === 'food').reduce((sum, e) => sum + e.amount, 0);
            const otherExpenses = dayExpenses.filter(e => e.category !== 'fuel' && e.category !== 'food').reduce((sum, e) => sum + e.amount, 0);
            const totalExpenses = dayExpenses.reduce((sum, e) => sum + e.amount, 0);
            const netProfit = totalIncome - totalExpenses;
            const totalMiles = dayMileage.reduce((sum, m) => sum + m.miles, 0);

            // Get notes from expense descriptions
            const notes = dayExpenses
                .filter(e => e.description && e.description.trim())
                .map(e => e.description)
                .join(', ');

            const formattedDate = new Date(date).toLocaleDateString('en-GB', { 
                day: '2-digit', 
                month: '2-digit', 
                year: 'numeric' 
            });

            return `
                <tr>
                    <td>${formattedDate}</td>
                    <td class="text-right">${formatCurrency(totalIncome)}</td>
                    <td class="text-right">${fuelCost > 0 ? formatCurrency(fuelCost) : '-'}</td>
                    <td class="text-right">${mealCost > 0 ? formatCurrency(mealCost) : '-'}</td>
                    <td class="text-right">${otherExpenses > 0 ? formatCurrency(otherExpenses) : '-'}</td>
                    <td class="text-right">${formatCurrency(totalExpenses)}</td>
                    <td class="text-right ${netProfit >= 0 ? 'income' : 'expense'}" style="font-weight: 600;">${formatCurrency(netProfit)}</td>
                    <td class="text-right">${totalMiles > 0 ? Math.round(totalMiles) : '-'}</td>
                    <td style="max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(notes)}">${escapeHtml(notes || '-')}</td>
                </tr>
            `;
        }).join('');

        tableContainer.innerHTML = `
            <table>
                <thead>
                    <tr>
                        <th>Date</th>
                        <th class="text-right">Income</th>
                        <th class="text-right">Fuel</th>
                        <th class="text-right">Meals</th>
                        <th class="text-right">Other</th>
                        <th class="text-right">Total Exp.</th>
                        <th class="text-right">Net Profit</th>
                        <th class="text-right">Miles</th>
                        <th>Notes</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows}
                </tbody>
            </table>
        `;
    }

    // === EDIT MODAL ===
    openEditModal(type, id) {
        const entry = this.store.getEntry(type, id);
        if (!entry) return;

        this.currentEditType = type;
        this.currentEditId = id;

        const modal = document.getElementById('editModal');
        const modalTitle = document.getElementById('modalTitle');
        const modalBody = document.getElementById('modalBody');

        if (!modal || !modalTitle || !modalBody) return;

        const titles = { income: 'Edit Income', expenses: 'Edit Expense', mileage: 'Edit Mileage' };
        modalTitle.textContent = titles[type] || 'Edit Entry';

        if (type === 'income') {
            modalBody.innerHTML = `
                <div class="form">
                    <div class="form-group">
                        <label>Amount (£)</label>
                        <input type="number" id="editAmount" step="0.01" value="${entry.amount}" required>
                    </div>
                    <div class="form-group">
                        <label>Description</label>
                        <input type="text" id="editDescription" value="${escapeHtml(entry.description)}" required>
                    </div>
                    <div class="form-group">
                        <label>Date</label>
                        <input type="date" id="editDate" value="${entry.date}" required>
                    </div>
                </div>
            `;
        } else if (type === 'expenses') {
            modalBody.innerHTML = `
                <div class="form">
                    <div class="form-group">
                        <label>Category</label>
                        <select id="editCategory" required>
                            <option value="fuel" ${entry.category === 'fuel' ? 'selected' : ''}>⛽ Fuel</option>
                            <option value="food" ${entry.category === 'food' ? 'selected' : ''}>🍔 Food</option>
                            <option value="vehicle_maintenance" ${entry.category === 'vehicle_maintenance' ? 'selected' : ''}>🔧 Vehicle Maintenance</option>
                            <option value="tools" ${entry.category === 'tools' ? 'selected' : ''}>🛠️ Tools</option>
                            <option value="clothes" ${entry.category === 'clothes' ? 'selected' : ''}>👔 Work Clothes</option>
                            <option value="insurance" ${entry.category === 'insurance' ? 'selected' : ''}>🛡️ Insurance</option>
                            <option value="phone" ${entry.category === 'phone' ? 'selected' : ''}>📱 Phone/Internet</option>
                            <option value="office" ${entry.category === 'office' ? 'selected' : ''}>🏢 Office Supplies</option>
                            <option value="other" ${entry.category === 'other' ? 'selected' : ''}>📦 Other</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label>Amount (£)</label>
                        <input type="number" id="editAmount" step="0.01" value="${entry.amount}" required>
                    </div>
                    <div class="form-group">
                        <label>Description</label>
                        <input type="text" id="editDescription" value="${escapeHtml(entry.description)}" required>
                    </div>
                    <div class="form-group">
                        <label>Date</label>
                        <input type="date" id="editDate" value="${entry.date}" required>
                    </div>
                </div>
            `;
        } else if (type === 'mileage') {
            modalBody.innerHTML = `
                <div class="form">
                    <div class="form-group">
                        <label>Start Odometer</label>
                        <input type="number" id="editStartOdo" step="0.1" value="${entry.start}" required>
                    </div>
                    <div class="form-group">
                        <label>End Odometer</label>
                        <input type="number" id="editEndOdo" step="0.1" value="${entry.end}" required>
                    </div>
                    <div class="form-group">
                        <label>Fuel Added (Litres)</label>
                        <input type="number" id="editFuel" step="0.01" value="${entry.fuel || 0}">
                    </div>
                    <div class="form-group">
                        <label><input type="checkbox" id="editFullTank" ${entry.fullTank ? 'checked' : ''}> Full tank fill-up</label>
                    </div>
                    <div class="form-group">
                        <label>Date</label>
                        <input type="date" id="editDate" value="${entry.date}" required>
                    </div>
                    <div id="editValidationWarning"></div>
                </div>
            `;

            setTimeout(() => {
                const startInput = document.getElementById('editStartOdo');
                const endInput = document.getElementById('editEndOdo');
                const warningDiv = document.getElementById('editValidationWarning');

                const validate = () => {
                    const start = parseFloat(startInput.value) || 0;
                    const end = parseFloat(endInput.value) || 0;
                    
                    if (end <= start && end > 0) {
                        warningDiv.innerHTML = '<div class="validation-warning">⚠️ End odometer must be greater than start</div>';
                    } else if ((end - start) > 500) {
                        warningDiv.innerHTML = '<div class="validation-warning">⚠️ That\'s a lot of miles. Please confirm.</div>';
                    } else {
                        warningDiv.innerHTML = '';
                    }
                };

                startInput.addEventListener('input', validate);
                endInput.addEventListener('input', validate);
            }, 100);
        }

        modal.classList.add('active');
    }

    closeEditModal() {
        const modal = document.getElementById('editModal');
        if (modal) {
            modal.classList.remove('active');
            this.currentEditType = null;
            this.currentEditId = null;
        }
    }

    saveEdit() {
        if (!this.currentEditType || !this.currentEditId) return;

        const type = this.currentEditType;
        const id = this.currentEditId;
        let updatedData = {};

        if (type === 'income') {
            const amount = parseFloat(document.getElementById('editAmount').value);
            const description = document.getElementById('editDescription').value;
            const date = document.getElementById('editDate').value;
            
            if (!amount || !description || !date) {
                showToast('Please fill all fields', 'error');
                return;
            }
            updatedData = { amount, description, date };
        } else if (type === 'expenses') {
            const category = document.getElementById('editCategory').value;
            const amount = parseFloat(document.getElementById('editAmount').value);
            const description = document.getElementById('editDescription').value;
            const date = document.getElementById('editDate').value;

            if (!category || !amount || !description || !date) {
                showToast('Please fill all fields', 'error');
                return;
            }
            updatedData = { category, amount, description, date };
        } else if (type === 'mileage') {
            const start = parseFloat(document.getElementById('editStartOdo').value);
            const end = parseFloat(document.getElementById('editEndOdo').value);
            const fuel = parseFloat(document.getElementById('editFuel').value) || 0;
            const fullTank = document.getElementById('editFullTank').checked;
            const date = document.getElementById('editDate').value;

            if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < 0 || !date) {
                showToast('Please fill all required fields', 'error');
                return;
            }

            if (end <= start) {
                showToast('End odometer must be greater than start', 'error');
                return;
            }

            const miles = end - start;
            const mpg = (fuel > 0 && fullTank) ? (miles * 4.54609) / fuel : 0;
            updatedData = { start, end, fuel, fullTank, miles, mpg, date };
        }

        let updated;
        try { updated=this.store.updateEntry(type,id,updatedData); } catch(e) { showToast(e.message,"error"); return; }
        if (updated) {
            showToast('Entry updated!', 'success');
            this.closeEditModal();
            this.renderAll();
            this.renderDailyLogForDate();
        } else {
            showToast('Error updating entry', 'error');
        }
    }

    // === VIEW TOGGLE ===
    setupViewToggles() {
        const mileageToggles = document.querySelectorAll('.view-toggle .toggle-btn');
        const mileageList = document.getElementById('mileageList');
        const mileageTable = document.getElementById('mileageTable');

        mileageToggles.forEach(btn => {
            btn.addEventListener('click', () => {
                const view = btn.dataset.view;
                mileageToggles.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');

                if (view === 'table') {
                    if (mileageList) mileageList.style.display = 'none';
                    if (mileageTable) mileageTable.style.display = 'block';
                    this.renderMileageTable();
                } else {
                    if (mileageList) mileageList.style.display = 'flex';
                    if (mileageTable) mileageTable.style.display = 'none';
                }
            });
        });
    }

    renderMileageTable() {
        const tbody = document.getElementById('mileageTableBody');
        if (!tbody) return;

        const sorted = [...this.store.data.mileage].sort((a, b) => new Date(b.date) - new Date(a.date));

        if (sorted.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" style="text-align: center; padding: 2rem; color: #9CA3AF;">No mileage entries yet</td></tr>';
            return;
        }

        tbody.innerHTML = sorted.map(entry => `
            <tr>
                <td>${formatDate(entry.date)}</td>
                <td>${entry.start.toFixed(1)}</td>
                <td>${entry.end.toFixed(1)}</td>
                <td>${entry.miles.toFixed(1)}</td>
                <td>${entry.fuel ? entry.fuel.toFixed(2) : '-'}</td>
                <td>${entry.mpg > 0 ? entry.mpg.toFixed(1) : '-'}</td>
                <td>${entry.fullTank ? '✓' : '-'}</td>
                <td class="table-actions">
                    <button class="icon-btn edit" onclick="app.openEditModal('mileage', ${entry.id})" title="Edit">✎</button>
                    <button class="icon-btn delete" onclick="app.deleteEntry('mileage', ${entry.id})" title="Delete">×</button>
                </td>
            </tr>
        `).join('');
    }

    deleteEntry(type, id) {
        if (confirm('Are you sure you want to delete this entry?')) {
            try { this.store.deleteEntry(type,id); } catch(e) { showToast(e.message,"error"); return; }
            showToast('Entry deleted', 'success');
            this.renderAll();
        }
    }
}

// Initialize app when DOM is ready
let app;
document.addEventListener('DOMContentLoaded', () => {
    app = new SoleTraderApp();
});
