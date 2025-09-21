const myVisualImages = ['gen1.jpg', 'gen2.jpg', 'gen3.jpg', 'gen4.jpg', 'gen5.jpg', 'gen6.jpg', 'gen7.jpg', 'gen8.jpg'];
const myAiVideos = ['explainer1.mp4', 'explainer2.mp4', 'explainer3.mp4', 'explainer4.mp4'];
let map, communityMap, drawnItems, drawControl, chart, pollutionChart, lastCalc, communityData = [],
    locationDetected = false,
    currentLanguage = 'en';

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('main-app').style.display = 'none';
    document.getElementById('login-container').style.display = 'flex';
    initializeMaps();
    changeLanguage('en');
    setupEventListeners();
});

function initializeMaps() {
    try {
        const osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' });
        const satelliteLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles &copy; Esri' });
        map = L.map('map', { layers: [satelliteLayer] }).setView([23.1815, 79.9864], 12);
        L.control.layers({ "Satellite": satelliteLayer, "Street View": osmLayer }).addTo(map);
        drawnItems = new L.FeatureGroup();
        map.addLayer(drawnItems);
        drawControl = new L.Control.Draw({
            edit: { featureGroup: drawnItems },
            draw: { polygon: false, polyline: false, circle: false, marker: false, circlemarker: false, rectangle: { shapeOptions: { color: '#ffc857' } } }
        });
        map.addControl(drawControl);
        map.on(L.Draw.Event.CREATED, function(event) {
            const layer = event.layer;
            drawnItems.clearLayers();
            drawnItems.addLayer(layer);
            const areaInSqFt = (L.GeometryUtil.geodesicArea(layer.getLatLngs()[0]) * 10.7639).toFixed(0);
            document.getElementById("roofArea").value = areaInSqFt;
            showMessage(`Roof area selected: ${areaInSqFt} sq ft`, 'success');
        });
        communityMap = L.map('communityMap').setView([20.5937, 78.9629], 5);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(communityMap);
        autoDetectLocation();
    } catch (e) {
        console.error("Map initialization failed:", e);
    }
}

function setupEventListeners() {
    document.querySelectorAll('.nav-link').forEach(link => {
        link.addEventListener('click', function(e) {
            e.preventDefault();
            showSection(this.getAttribute('data-target'));
            document.getElementById('navMenu').classList.remove('active');
        });
    });
    document.getElementById('navToggle').addEventListener('click', () => { document.getElementById('navMenu').classList.toggle('active'); });
    document.querySelector('.contact-form').addEventListener('submit', (e) => {
        e.preventDefault();
        showMessage('Message sent successfully!', 'success');
        e.target.reset();
    });
    document.getElementById('addressInput').addEventListener('keydown', (event) => { if (event.key === 'Enter') getLocation(); });
    document.getElementById('langSelect').addEventListener('change', (e) => { changeLanguage(e.target.value); });
}

// ===== CORE APP LOGIC & AI FUNCTIONS =====

function handleLogin() {
    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;
    if (username === 'nasa' && password === '1234') {
        document.getElementById('login-container').style.display = 'none';
        document.getElementById('main-app').style.display = 'flex';
        showSection('#home');
    } else {
        showMessage("Invalid username or password.", 'error');
    }
}

async function calculate() {
    showMessage("Calculating your solar potential...");
    const bill = parseFloat(document.getElementById("bill").value);
    const tariff = parseFloat(document.getElementById("tariff").value);
    const costPerKw = parseFloat(document.getElementById("cost").value);
    if (isNaN(bill) || isNaN(tariff) || isNaN(costPerKw) || bill <= 0 || tariff <= 0 || costPerKw <= 0) {
        showMessage("Please enter valid positive numbers for bill, tariff, and cost.", "error");
        return;
    }
    const budget = parseFloat(document.getElementById("budget").value) || Infinity;
    const roofArea = parseFloat(document.getElementById("roofArea").value) || Infinity;
    const monthlyIncome = parseFloat(document.getElementById("monthlyIncome").value) || 0;
    const state = document.getElementById("stateSelect").value;
    const bank = document.getElementById("bankSelect").value;
    const panelType = document.getElementById("panelTypeSelect").value;
    
    const locationData = await getLocation();
    if (!locationData) {
        showMessage("Location not found. Please enter a valid address.", 'error');
        return;
    }
    
    const solarData = await getNasaSolarData(locationData.lat, locationData.lon);
    const aqiData = await getAqiData(locationData.lat, locationData.lon);
    
    const units = bill / tariff;
    let requiredKw = (units / (solarData.avgInsolation * 30));
    if (roofArea !== Infinity && roofArea > 0) {
        const maxKwFromRoof = (roofArea / (panelType === 'MONO' ? 80 : 100));
        if (requiredKw > maxKwFromRoof) {
            requiredKw = maxKwFromRoof;
            showMessage("System size adjusted to fit your roof area.", 'success');
        }
    }
    let installCost = (requiredKw * costPerKw);
    if (installCost > budget) {
        requiredKw = (budget / costPerKw);
        installCost = budget;
        showMessage("System size adjusted to fit your budget.", 'success');
    }
    const monthlySavings = (units * tariff * 0.9);
    const payback = (monthlySavings > 0) ? (installCost / (monthlySavings * 12)) : "N/A";
    const co2 = (requiredKw * 1.5);
    const trees = Math.round(co2 * 45);
    
    const subsidyInfo = checkSubsidyEligibility(state, monthlyIncome, bill, requiredKw, installCost);
    const finalCostAfterSubsidy = installCost - subsidyInfo.subsidyAmount;
    const loanInfo = getLoanInfo(bank, finalCostAfterSubsidy);
    
    lastCalc = {
        bill, requiredKw: requiredKw.toFixed(2), installCost: installCost.toFixed(0), monthlySavings: monthlySavings.toFixed(0),
        payback: payback !== "N/A" ? payback.toFixed(1) : payback, co2: co2.toFixed(1), trees, aqiData, 
        subsidyInfo, loanInfo, finalCostAfterSubsidy: finalCostAfterSubsidy.toFixed(0)
    };
    
    displayResults(lastCalc);
    displaySubsidyResults(subsidyInfo, installCost, loanInfo);
    updateGamificationResults(lastCalc);
    updateCommunityData({ co2: parseFloat(lastCalc.co2), trees, lat: locationData.lat, lon: locationData.lon });
    displayAqiResults(aqiData);
}

const scripts = {
    hi: (data) => `नमस्ते! आपके ₹${data.bill} के बिल के आधार पर, आपको लगभग ${data.requiredKw} किलोवाट का सोलर सिस्टम चाहिए। इसका अनुमानित खर्च ₹${data.installCost} होगा। आप हर महीने लगभग ₹${data.monthlySavings} बचाएंगे और आपका पैसा ${data.payback} साल में वसूल हो जाएगा। यह ${data.co2} टन कार्बन डाइऑक्साइड बचाने के बराबर है, जो ${data.trees} पेड़ लगाने जैसा है।`,
    en: (data) => `Hello! Based on your bill of ₹${data.bill}, you'll need an approximate ${data.requiredKw} kilowatt solar system. The estimated cost will be ₹${data.installCost}. You'll save around ₹${data.monthlySavings} per month, and the payback period is ${data.payback} years. This is equivalent to saving ${data.co2} tons of carbon dioxide, which is like planting ${data.trees} trees.`
};

function generateAI() {
    if (!lastCalc) {
        showMessage('Please run a calculation first to generate an AI explainer.', 'error');
        return;
    }
    const lang = document.getElementById('langSelect').value;
    const scriptText = scripts[lang](lastCalc);
    document.getElementById('anim-main').textContent = scriptText;
    showSection('#ai-explainer');
    showMessage("AI Solar Analysis Generated!", 'success');
}

function playSpeech() {
    const text = document.getElementById('anim-main').textContent;
    if (!text || text.includes("Your generated script")) {
        showMessage("Please generate an analysis first.", "error");
        return;
    }
    if (speechSynthesis.speaking) {
        speechSynthesis.cancel();
    }
    const utterance = new SpeechSynthesisUtterance(text);
    const lang = document.getElementById('langSelect').value;
    utterance.lang = lang === 'hi' ? 'hi-IN' : 'en-US';
    speechSynthesis.speak(utterance);
}

function pauseSpeech() {
    if (speechSynthesis.speaking) {
        speechSynthesis.cancel();
    }
}

async function autoDetectLocation() {
    if (locationDetected) return;
    locationDetected = true;
    showMessage("Attempting to auto-detect your location...");
    navigator.geolocation.getCurrentPosition(
        async (pos) => {
            const { latitude, longitude } = pos.coords;
            map.setView([latitude, longitude], 18);
            showMessage("GPS location detected!", 'success');
            const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`);
            const data = await response.json();
            document.getElementById('addressInput').value = data.display_name;
        },
        async () => {
            showMessage("GPS failed. Trying to find city via IP address...");
            try {
                const response = await fetch('https://ipapi.co/json/');
                const data = await response.json();
                map.setView([data.latitude, data.longitude], 12);
                document.getElementById('addressInput').value = `${data.city}, ${data.region}`;
                showMessage(`Approximate location found: ${data.city}`, 'success');
            } catch (ipErr) {
                showMessage("Automatic location detection failed.", 'error');
            }
        }
    );
}

async function getLocation() {
    const addressText = document.getElementById('addressInput').value;
    if (!addressText) {
        showMessage("Please enter an address or city.", "error");
        return null;
    }
    try {
        const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(addressText)}`);
        const data = await response.json();
        if (data && data.length > 0) {
            const loc = data[0];
            map.setView([loc.lat, loc.lon], 16);
            return { lat: parseFloat(loc.lat), lon: parseFloat(loc.lon) };
        } else {
            showMessage("Could not find location.", "error");
            return null;
        }
    } catch (e) {
        console.error("Geocoding Error:", e);
        return null;
    }
}

async function getNasaSolarData(lat, lon) {
    const weatherInfoEl = document.getElementById("weather-info");
    weatherInfoEl.style.display = 'block';
    weatherInfoEl.textContent = "Fetching data from NASA...";
    try {
        const response = await fetch(
            `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=ALLSKY_SFC_SW_DWN&community=RE&longitude=${lon}&latitude=${lat}&format=JSON&start=2024&end=2024`
        );

        if (!response.ok) throw new Error('Server error');
        const data = await response.json();
        const avgInsolation = data.properties.parameter.ALLSKY_SFC_SW_DWN.mean;
        if (avgInsolation > 0) {
            weatherInfoEl.textContent = `☀️ NASA Data: Avg. ${avgInsolation.toFixed(2)} kWh/m²/day.`;
            return { avgInsolation };
        }
        throw new Error('Invalid NASA data');
    } catch (e) {
        weatherInfoEl.textContent = "⚠️ NASA data unavailable. Using estimate (4.5 kWh).";
        return { avgInsolation: 4.5 };
    }
}

async function getAqiData(lat, lon) {
    try {
        const response = await fetch(`https://api.waqi.info/feed/geo:${lat};${lon}/?token=demo`);
        if (!response.ok) throw new Error('Server error');
        const data = await response.json();
        return data.status === "ok" ? { aqi: data.data.aqi, city: data.data.city.name } : null;
    } catch (e) {
        console.error("AQI Data Fetch Error:", e);
        return null;
    }
}

function showSection(targetId) {
    document.querySelectorAll('.page-section').forEach(s => s.classList.remove('active'));
    const target = document.querySelector(targetId);
    if (target) target.classList.add('active');
    if (targetId === '#dashboard') renderDashboard();
}

function showMessage(message, type = '') {
    const box = document.getElementById('messageBox');
    box.textContent = message;
    box.className = 'message-box';
    if (type) box.classList.add(type);
    box.classList.add('show');
    setTimeout(() => { box.classList.remove('show'); }, 4000);
}

function resetAll() {
    document.getElementById("bill").value = 2000;
    document.getElementById("budget").value = "";
    document.getElementById("roofArea").value = "";
    document.getElementById("addressInput").value = "";
    document.getElementById("results").style.display = "none";
    document.getElementById("subsidy-results").style.display = "none";
    document.getElementById("gamification-results").style.display = "none";
    document.getElementById("weather-info").style.display = "none";
    document.getElementById("emi-title").style.display = "none";
    document.getElementById("pollution-title").style.display = "none";
    document.querySelectorAll('.chart-container').forEach(c => c.style.display = 'none');
    if (chart) chart.destroy();
    if (pollutionChart) pollutionChart.destroy();
    drawnItems.clearLayers();
    showMessage("Form has been reset.", 'success');
}

function displayResults(data) {
    document.getElementById("results").style.display = "grid";
    document.getElementById("results").innerHTML = `<div class="result-stat-card"><h3>${data.requiredKw} kW</h3><p>System Size</p></div><div class="result-stat-card"><h3>₹${data.installCost}</h3><p>Total Cost</p></div><div class="result-stat-card"><h3>₹${data.monthlySavings}</h3><p>Monthly Savings</p></div><div class="result-stat-card"><h3>${data.payback} yrs</h3><p>Payback</p></div><div class="result-stat-card"><h3>${data.co2} t/yr</h3><p>CO₂ Saved</p></div><div class="result-stat-card"><h3>${data.trees}</h3><p>Trees Equivalent</p></div>`;
    
    const emiChartEl = document.getElementById("emiChart");
    const emiTitleEl = document.getElementById("emi-title");
    
    emiTitleEl.style.display = 'block';
    emiChartEl.parentElement.style.display = 'block';
    
    if (chart) chart.destroy();
    chart = new Chart(emiChartEl.getContext("2d"), { type: "bar", data: { labels: ["12 EMI", "24 EMI", "36 EMI"], datasets: [{ label: "Monthly Payment (₹)", data: [(data.finalCostAfterSubsidy / 12).toFixed(0), (data.finalCostAfterSubsidy / 24).toFixed(0), (data.finalCostAfterSubsidy / 36).toFixed(0)], backgroundColor: ["#ff9d00", "#00c6ff", "#0072ff"] }] } });
    
    if (data.aqiData && data.aqiData.aqi) {
        displayPollutionChart(data.aqiData.aqi, data.co2);
    }
}

function displayPollutionChart(aqi, co2Saved) {
    const pollutionChartEl = document.getElementById("pollutionChart");
    const pollutionTitleEl = document.getElementById("pollution-title");
    
    pollutionTitleEl.style.display = 'block';
    pollutionChartEl.parentElement.style.display = 'block';
    
    const aqiReduction = co2Saved * 5;
    const newAqi = Math.max(0, (aqi - aqiReduction));
    
    if (pollutionChart) pollutionChart.destroy();
    pollutionChart = new Chart(pollutionChartEl.getContext("2d"), { type: "doughnut", data: { labels: ["Remaining AQI", "AQI Reduced by Solar"], datasets: [{ label: "Air Quality Index (AQI)", data: [newAqi, aqiReduction], backgroundColor: ["#ff9d00", "#23d160"], hoverOffset: 4 }] }, options: { responsive: true, plugins: { legend: { position: 'top' }, title: { display: true, text: `Original AQI: ${aqi}` } } } });
}

function updateGamificationResults(data) {
    const annualKwh = data.requiredKw * 4.5 * 365;
    const roverDays = (annualKwh / 2.5).toFixed(0);
    const issSeconds = ((data.requiredKw / 120) * 3600).toFixed(0);
    const gamificationEl = document.getElementById("gamification-results");
    gamificationEl.style.display = "block";
    gamificationEl.innerHTML = `<div class="gamification-results-card"><h3>🚀 Your Mission Impact</h3><p>Your annual energy could power NASA's <strong>Perseverance Rover on Mars for ${roverDays} days!</strong></p><p>It could also power the <strong>International Space Station for ${issSeconds} seconds!</strong></p><button class="btn" style="width:auto; margin-top:15px;" onclick="showColonistModal()">Activate Solar Colonist Mode</button></div>`;
}

function showColonistModal() {
    if (!lastCalc) { showMessage('Please calculate your Earth-based system first!', 'error'); return; }
    const kw = parseFloat(lastCalc.requiredKw);
    document.getElementById('mars-kw').textContent = `${(kw * 2.3).toFixed(2)} kW`;
    document.getElementById('mars-battery').textContent = `${(kw * 10 * 5).toFixed(1)} kWh`;
    document.getElementById('moon-kw').textContent = `${(kw * 1.1).toFixed(2)} kW`;
    document.getElementById('moon-battery').textContent = `${(kw * 10 * 20).toFixed(1)} kWh`;
    document.getElementById('colonist-modal').style.display = 'flex';
}

function closeColonistModal() {
    document.getElementById('colonist-modal').style.display = 'none';
}

function updateCommunityData(data) {
    communityData.push(data);
    if (document.querySelector('#dashboard').classList.contains('active')) {
        renderDashboard();
    }
}

function renderDashboard() {
    let totalCo2 = 0, totalTrees = 0;
    communityData.forEach(item => {
        totalCo2 += item.co2;
        totalTrees += item.trees;
    });
    document.getElementById("totalCo2").textContent = `${totalCo2.toFixed(1)} t/yr`;
    document.getElementById("totalTrees").textContent = totalTrees;
    document.getElementById("totalUsers").textContent = communityData.length;
    if (communityData.length > 0) {
        const latest = communityData[communityData.length - 1];
        L.circleMarker([latest.lat, latest.lon], { radius: 8, fillColor: "#ff9d00", color: "#fff", weight: 1, opacity: 1, fillOpacity: 0.8 }).addTo(communityMap);
    }
}

function displayAqiResults(aqiData) {
    const aqiContainer = document.getElementById('aqi-container');
    const aqiEl = document.getElementById('aqi-results');
    if (!aqiData || typeof aqiData.aqi === 'undefined') {
        aqiContainer.style.display = 'none';
        return;
    }
    let quality = '', color = '';
    if (aqiData.aqi <= 50) { quality = 'Good'; color = '#23d160'; }
    else if (aqiData.aqi <= 100) { quality = 'Moderate'; color = '#ff9d00'; }
    else { quality = 'Unhealthy'; color = '#ff3860'; }
    aqiEl.innerHTML = `<p style="margin-bottom: 0.5rem;"><strong>City:</strong> ${aqiData.city.split(',')[0]}</p><h3 style="font-size: 2.5rem; color: ${color}; margin: 0.5rem 0;">${aqiData.aqi}</h3><p style="color: ${color};"><strong>${quality}</strong></p>`;
    aqiContainer.style.display = 'block';
}

function displaySubsidyResults(subsidyInfo, totalCost, loanInfo) {
    const subsidyEl = document.getElementById("subsidy-results");
    subsidyEl.style.display = "block";
    if (!subsidyInfo.isEligible) {
        subsidyEl.innerHTML = `<div class="gamification-results-card" style="border-left: 4px solid #ff3860;"><h3>❌ Not Eligible for Subsidy</h3><p>Your electricity bill is very low, which suggests solar energy might not be the most economical option for you right now.</p></div>`;
    } else {
        let loanDetails = '';
        if (loanInfo.bankName !== 'No Loan') {
            const monthlyEMI = loanInfo.monthlyEMI.toFixed(0);
            loanDetails = `<p>Your estimated <strong>${loanInfo.bankName}</strong> EMI is <strong>₹${monthlyEMI.toLocaleString()}/month</strong> for a period of ${loanInfo.loanTenure} years.</p>`;
        }
        subsidyEl.innerHTML = `<div class="gamification-results-card"><h3>💰 Your Subsidy Potential</h3><p>Based on your details, you may be eligible for the <strong>${subsidyInfo.schemeName}</strong>.</p><p>Estimated Subsidy Amount: <strong>₹${subsidyInfo.subsidyAmount.toLocaleString()}</strong></p><p>Cost after subsidy: <strong>₹${(totalCost - subsidyInfo.subsidyAmount).toLocaleString()}</strong></p>${loanDetails}<p class="small-text">This is an estimate. Final amount may vary. Apply on the official government portal.</p></div>`;
    }
}

function checkSubsidyEligibility(state, income, monthlyBill, systemSize, totalCost) {
    let subsidyAmount = 0;
    let schemeName = "No specific scheme found";
    let isEligible = false;
    if (monthlyBill >= 500) { isEligible = true; } 
    else { return { isEligible: false, schemeName, subsidyAmount: 0 }; }
    
    if (state === 'MP') {
        if (income <= 25000 && systemSize <= 3) {
            subsidyAmount = Math.min(60000, totalCost * 0.4);
            schemeName = "PM Surya Ghar (Madhya Pradesh)";
        } else if (systemSize > 3 && systemSize <= 10) {
            subsidyAmount = Math.min(78000, totalCost * 0.3);
            schemeName = "PM Surya Ghar (Madhya Pradesh)";
        }
    } else if (state === 'UP') {
        if (income <= 20000) {
            subsidyAmount = Math.min(50000, totalCost * 0.35);
            schemeName = "UP Solar Rooftop Subsidy Scheme";
        }
    } else if (state === 'GUJ') {
        if (systemSize <= 3) {
            subsidyAmount = Math.min(80000, totalCost * 0.5);
            schemeName = "Gujarat Solar Subsidy Scheme";
        }
    }
    return { isEligible, schemeName, subsidyAmount };
}

function getLoanInfo(bank, costAfterSubsidy) {
    if (bank === 'NONE') { return { bankName: 'No Loan', loanAmount: 0, loanTenure: 0, monthlyEMI: 0 }; }
    let loanRate = 0, loanTenure = 5;
    const loanAmount = costAfterSubsidy;
    if (bank === 'SBI') { loanRate = 8.5; } 
    else if (bank === 'HDFC') { loanRate = 9.2; } 
    else if (bank === 'PNB') { loanRate = 8.8; }
    const monthlyRate = loanRate / 12 / 100;
    const numberOfMonths = loanTenure * 12;
    const monthlyEMI = loanAmount * monthlyRate * Math.pow(1 + monthlyRate, numberOfMonths) / (Math.pow(1 + monthlyRate, numberOfMonths) - 1);
    return { bankName: bank, loanAmount, loanTenure, monthlyEMI };
}

function generateExplainerVisual() {
    if (!lastCalc) { showMessage('Please run a calculation first.', 'error'); return; }
    const visualEl = document.getElementById('aiVisual');
    const placeholder = document.querySelector('.ai-visual-placeholder');
    const randomIndex = Math.floor(Math.random() * myVisualImages.length);
    visualEl.src = myVisualImages[randomIndex];
    placeholder.style.display = 'none';
    visualEl.style.display = 'block';
    showMessage("AI visual generated!", 'success');
}

function generateExplainerVideo() {
    if (!lastCalc) { showMessage('Please run a calculation first.', 'error'); return; }
    const videoEl = document.getElementById('aiVideo');
    const placeholder = document.querySelector('.ai-video-placeholder');
    const randomIndex = Math.floor(Math.random() * myAiVideos.length);
    videoEl.src = myAiVideos[randomIndex];
    placeholder.style.display = 'none';
    videoEl.style.display = 'block';
    videoEl.load();
    videoEl.play();
    showMessage("AI video generated!", 'success');
}

function addMessageToLog(content, type) {
    const chatLog = document.getElementById('chatLog');
    const messageDiv = document.createElement('div');
    messageDiv.className = `chat-message ${type}`;
    const sanitizedContent = content.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    messageDiv.innerHTML = sanitizedContent;
    chatLog.appendChild(messageDiv);
    chatLog.scrollTop = chatLog.scrollHeight;
}

function handleChatInput(event) {
    if (event.key === 'Enter') {
        askChatbot();
    }
}

async function askChatbot() {
    const inputEl = document.getElementById('chatInput');
    const input = inputEl.value.trim();
    if (!input) return;
    addMessageToLog(input, 'user-msg');
    inputEl.value = '';
    inputEl.disabled = true;
    const typingIndicator = document.getElementById('typing-indicator');
    typingIndicator.style.display = 'flex';
    try {
        // Mock API Call for demonstration purposes
        const mockResponse = {
            generated_text: "I'm a solar energy assistant. I can help you with information about solar panel installation, subsidies, and maintenance. How can I assist you today?"
        };
        
        await new Promise(resolve => setTimeout(resolve, 1000));
        
        const botReply = mockResponse.generated_text;
        addMessageToLog(botReply, 'bot-msg');
    } catch (error) {
        console.error("Chatbot Error:", error);
        addMessageToLog("Sorry, I am having trouble connecting. Please try again later.", 'bot-msg');
    } finally {
        typingIndicator.style.display = 'none';
        inputEl.disabled = false;
        inputEl.focus();
    }
}

const translations = {
    nav_home: { en: "Home", hi: "होम" }, nav_dashboard: { en: "Mission Control", hi: "मिशन कंट्रोल" }, nav_calculator: { en: "Calculator", hi: "कैलकुलेटर" }, nav_chatbot: { en: "AI Chatbot", hi: "AI चैटबॉट" }, nav_ai_explainer: { en: "Solar Analysis", hi: "सोलर विश्लेषण" }, nav_ai_visual: { en: "Your Solar Vision", hi: "आपका सोलर विजन" }, nav_ai_video: { en: "Installation Preview", hi: "इंस्टॉलेशन पूर्वावलोकन" }, nav_help: { en: "Help", hi: "सहायता" }, nav_contact: { en: "Contact", hi: "संपर्क" }, login_welcome: { en: "Welcome! Please log in to continue.", hi: "स्वागत है! जारी रखने के लिए कृपया लॉग इन करें।" }, login_btn: { en: "Login", hi: "लॉग इन करें" }, home_title: { en: "Light up Your Future with Solar Energy!", hi: "सौर ऊर्जा से अपने भविष्य को रोशन करें!" }, home_subtitle: { en: "Reduce your electricity bills, protect the environment, and move towards a self-reliant energy future. Our 'SOLAR FOR ALL' calculator and AI will guide you every step of the way.", hi: "अपने बिजली के बिल कम करें, पर्यावरण की रक्षा करें और आत्मनिर्भर ऊर्जा भविष्य की ओर बढ़ें। हमारा 'सोलर फॉर ऑल' कैलकुलेटर और AI हर कदम पर आपका मार्गदर्शन करेंगे।" }, home_card1_title: { en: "Instant Calculation", hi: "तुरंत गणना" }, home_card1_desc: { en: "Estimate your system size, cost, and savings in seconds.", hi: "सेकंडों में अपने सिस्टम का आकार, लागत और बचत का अनुमान लगाएं।" }, home_card1_btn: { en: "Go to Calculator", hi: "कैलकुलेटर पर जाएं" }, home_card2_title: { en: "AI Assistant", hi: "AI सहायक" }, home_card2_desc: { en: "Ask our AI chatbot anything about solar technology, subsidies, and maintenance.", hi: "हमारे AI चैटबॉट से सौर प्रौद्योगिकी, सब्सिडी और रखरखाव के बारे में कुछ भी पूछें।" }, home_card2_btn: { en: "Chat Now", hi: "अभी चैट करें" }, home_card3_title: { en: "Your Solar Vision", hi: "आपका सोलर विजन" }, home_card3_desc: { en: "Visualize your environmental impact with AI-generated reports and visuals.", hi: "AI-जनरेटेड रिपोर्ट और विज़ुअल के साथ अपने पर्यावरणीय प्रभाव की कल्पना करें।" }, home_card3_btn: { en: "See Visual", hi: "विज़ुअल देखें" }, home_card4_title: { en: "Community Impact", hi: "सामुदायिक प्रभाव" }, home_card4_desc: { en: "See the real-time environmental impact of our solar guardians worldwide.", hi: "दुनिया भर में हमारे सौर संरक्षकों के वास्तविक समय के पर्यावरणीय प्रभाव को देखें।" }, home_card4_btn: { en: "See Impact", hi: "प्रभाव देखें" }, gallery_title: { en: "Explore the World of Solar Energy", hi: "सौर ऊर्जा की दुनिया का अन्वेषण करें" }, gallery1_title: { en: "Rural Village with Solar Panels on Rooftops", hi: "छतों पर सौर पैनलों वाला ग्रामीण गाँव" }, gallery1_desc: { en: "This image shows a village where individual homes are equipped with rooftop solar panels.", hi: "यह छवि एक गाँव को दिखाती है जहाँ अलग-अलग घरों में छत पर सौर पैनल लगे हुए हैं।" }, gallery2_title: { en: "Village School with Solar Panels", hi: "सौर पैनलों वाला गाँव का स्कूल" }, gallery2_desc: { en: "This image highlights a village school powered by solar energy, enabling lighting and computers for students.", hi: "यह छवि सौर ऊर्जा से चलने वाले एक गाँव के स्कूल को दर्शाती है, जो छात्रों के लिए रोशनी और कंप्यूटर को संभव बनाता है।" }, gallery3_title: { en: "Agricultural Village with Solar-Powered Water Pump", hi: "सौर-संचालित जल पंप वाला कृषि गाँव" }, gallery3_desc: { en: "This image shows a solar-powered pump irrigating fields, reducing reliance on fossil fuels.", hi: "यह छवि खेतों की सिंचाई करते हुए एक सौर-संचालित पंप को दिखाती है, जिससे जीवाश्म ईंधन पर निर्भरता कम होती है।" }, gallery4_title: { en: "Night View of a Village Lit by Solar Streetlights", hi: "सौर स्ट्रीटलाइट्स से रोशन एक गाँव का रात का दृश्य" }, gallery4_desc: { en: "Solar streetlights enhance safety and extend evening activities in villages after dark.", hi: "सौर स्ट्रीटलाइट्स सुरक्षा बढ़ाती हैं और अँधेरा होने के बाद गाँवों में शाम की गतिविधियों का विस्तार करती हैं।" }, gallery5_title: { en: "Centralized Solar Mini-Grid in a Village", hi: "एक गाँव में केंद्रीकृत सौर मिनी-ग्रिड" }, gallery5_desc: { en: "Here, a small solar farm powers a cluster of homes, providing reliable electricity to a community.", hi: "यहाँ, एक छोटा सौर फार्म घरों के एक समूह को बिजली देता है, जिससे एक समुदाय को विश्वसनीय बिजली मिलती है।" }, dashboard_title: { en: "Mission Control: Community Impact", hi: "मिशन कंट्रोल: सामुदायिक प्रभाव" }, dashboard_stat1_title: { en: "Collective CO₂ Saved", hi: "सामूहिक CO₂ की बचत" }, dashboard_stat2_title: { en: "Guardians Joined", hi: "जुड़े हुए संरक्षक" }, dashboard_stat3_title: { en: "Equivalent Trees Planted", hi: "लगाए गए पेड़ों के बराबर" }, did_you_know_title: { en: "NASA Tech on Your Roof!", hi: "आपकी छत पर NASA तकनीक!" }, did_you_know_desc: { en: "The highly efficient solar cell technology we use today was pioneered by NASA to power satellites and spacecraft. By installing solar, you're using space-age tech to protect Earth!", hi: "आज हम जिस अत्यधिक कुशल सौर सेल तकनीक का उपयोग करते हैं, उसकी शुरुआत NASA ने उपग्रहों और अंतरिक्ष यान को बिजली देने के लिए की थी। सौर ऊर्जा लगाकर, आप पृथ्वी की रक्षा के लिए अंतरिक्ष-युग की तकनीक का उपयोग कर रहे हैं!" }, calc_title: { en: "Your Solar Calculator", hi: "आपका सोलर कैलकुलेटर" }, chat_title: { en: "Ask Your Solar Bot 🤖", hi: "अपने सोलर बॉट से पूछें 🤖" }, explainer_title: { en: "Solar Analysis", hi: "सोलर विश्लेषण" }, visual_title: { en: "Your Solar Vision", hi: "आपका सोलर विजन" }, video_title: { en: "Installation Preview", hi: "इंस्टॉलेशन पूर्वावलोकन" }, help_title: { en: "Help Center", hi: "सहायता केंद्र" }, contact_title: { en: "Contact Us", hi: "हमसे संपर्क करें" }, footer_text: { en: "&copy; 2025 SOLAR FOR ALL.", hi: "&copy; 2025 सभी के लिए सौर।" }, aqi_title: { en: "Live Air Quality", hi: "लाइव वायु गुणवत्ता" }, pollution_title: { en: "Pollution Reduction Impact", hi: "प्रदूषण में कमी का प्रभाव" }, calc_emi_title: { en: "EMI Comparison", hi: "EMI तुलना" }, explainer_generate_btn_text: { en: "Generate Solar Analysis", hi: "सौर विश्लेषण उत्पन्न करें" }, explainer_play_btn: { en: "Play", hi: "चलाएँ" }, explainer_stop_btn: { en: "Stop", hi: "रोकें" }, visual_placeholder: { en: "Visual will appear here", hi: "विज़ुअल यहाँ दिखाई देगा" }, video_placeholder: { en: "Video will appear here", hi: "वीडियो यहाँ दिखाई देगा" }, visual_generate_btn: { en: "Generate Visual", hi: "विज़ुअल उत्पन्न करें" }, video_generate_btn: { en: "Generate Video", hi: "वीडियो उत्पन्न करें" }, help_subtitle1: { en: "Here you will find answers to frequently asked questions about solar energy, our calculator, and services.", hi: "यहाँ आपको सौर ऊर्जा, हमारे कैलकुलेटर और सेवाओं के बारे में अक्सर पूछे जाने वाले प्रश्नों के उत्तर मिलेंगे।" }, faq1_q: { en: "What is solar energy?", hi: "सौर ऊर्जा क्या है?" }, faq1_a: { en: "Solar energy is energy generated by converting sunlight into electricity, typically using photovoltaic (PV) panels.", hi: "सौर ऊर्जा वह ऊर्जा है जो सूर्य के प्रकाश को बिजली में परिवर्तित करके उत्पन्न होती है, आमतौर पर फोटोवोल्टिक (PV) पैनलों का उपयोग करके।" }, faq2_q: { en: "What are the benefits of solar energy?", hi: "सौर ऊर्जा के क्या लाभ हैं?" }, faq2_a: { en: "Solar energy reduces electricity bills, decreases the carbon footprint, and provides energy independence.", hi: "सौर ऊर्जा बिजली के बिलों को कम करती है, कार्बन पदचिह्न को घटाती है, और ऊर्जा स्वतंत्रता प्रदान करती है।" }, contact_subtitle: { en: "Contact us to learn more about our solar energy solutions or for any inquiries.", hi: "हमारे सौर ऊर्जा समाधानों के बारे में अधिक जानने या किसी भी पूछताछ के लिए हमसे संपर्क करें।" }, contact_name_placeholder: { en: "Your Name", hi: "आपका नाम" }, contact_email_placeholder: { en: "Your Email", hi: "आपका ईमेल" }, contact_message_placeholder: { en: "Your Message", hi: "आपका संदेश" }, contact_send_btn: { en: "Send Message", hi: "संदेश भेजें" }, calc_calc_btn: { en: "Calculate", hi: "गणना करें" }, calc_reset_btn: { en: "Reset", hi: "पुनर्स्थापित करें" }, chat_placeholder: { en: "e.g., How much does solar energy cost?", hi: "उदाहरण के लिए, सौर ऊर्जा की लागत कितनी है?" }, chat_send_btn: { en: "Send", hi: "भेजें" }, chat_welcome: { en: "Hello! I'm here to answer your questions about solar energy.", hi: "नमस्ते! मैं सौर ऊर्जा के बारे में आपके सवालों का जवाब देने के लिए यहाँ हूँ।" }, surveyor_title: { en: "Virtual Roof Surveyor", hi: "आभासी छत सर्वेक्षक" }, surveyor_address_label: { en: "Enter your exact address or just your city name.", hi: "अपना सटीक पता या सिर्फ़ अपने शहर का नाम दर्ज करें।" }, surveyor_instructions: { en: "Use the draw tool (■) on the map for exact area.", hi: "सटीक क्षेत्र के लिए मैप पर ड्रा टूल (■) का उपयोग करें।" }, calc_heading: { en: "SOLAR FOR ALL", hi: "सभी के लिए सौर" }, calc_subtitle: { en: "Enter your bill/units to get system size, cost, and savings.", hi: "अपने बिल/इकाइयां दर्ज करें ताकि सिस्टम का आकार, लागत और बचत का पता चले।" }, calc_bill_label: { en: "Monthly Bill (₹)", hi: "मासिक बिल (₹)" }, calc_budget_label: { en: "Budget (₹)", hi: "बजट (₹)" }, calc_tariff_label: { en: "Tariff (₹/unit)", hi: "टैरिफ (₹/यूनिट)" }, calc_cost_label: { en: "Cost per kW (₹)", hi: "प्रति किलोवाट लागत (₹)" }, calc_roof_label: { en: "Roof Area (sq ft)", hi: "छत का क्षेत्रफल (वर्ग फुट)" }, calc_lang_label: { en: "Language", hi: "भाषा" }, schemes_title: { en: "Government Schemes & Subsidy", hi: "सरकारी योजनाएँ और सब्सिडी" }, schemes_subtitle: { en: "Get an estimate of your government subsidy.", hi: "अपनी सरकारी सब्सिडी का अनुमान प्राप्त करें।" }, schemes_state: { en: "State", hi: "राज्य" }, schemes_income: { en: "Monthly Income (₹)", hi: "मासिक आय (₹)" }, schemes_bank: { en: "Loan Bank", hi: "ऋण बैंक" }, schemes_panel: { en: "Panel Type", hi: "पैनल प्रकार" }, colonist_title: { en: "Solar Colonist Mode", hi: "सौर उपनिवेशक मोड" }, colonist_subtitle: { en: "Here's the solar setup your home would need to survive off-world.", hi: "यहाँ वह सौर सेटअप है जिसकी आपके घर को बाहरी दुनिया में जीवित रहने के लिए ज़रूरत होगी।" }
};

function changeLanguage(lang) {
    currentLanguage = lang;
    document.querySelectorAll('[data-lang-key]').forEach(element => {
        const key = element.getAttribute('data-lang-key');
        if (translations[key] && translations[key][lang]) {
            let text = translations[key][lang];
            // If a calculation has been done, update dynamic text
            if (lastCalc) {
                 text = text.replace('{requiredKw}', lastCalc.requiredKw);
                 text = text.replace('{installCost}', lastCalc.installCost.toLocaleString());
                 text = text.replace('{monthlySavings}', lastCalc.monthlySavings.toLocaleString());
                 text = text.replace('{payback}', lastCalc.payback);
                 text = text.replace('{co2}', lastCalc.co2);
                 text = text.replace('{trees}', lastCalc.trees);
                 text = text.replace('{roverDays}', (lastCalc.requiredKw * 4.5 * 365 / 2.5).toFixed(0));
                 text = text.replace('{issSeconds}', ((lastCalc.requiredKw / 120) * 3600).toFixed(0));
                 text = text.replace('{schemeName}', lastCalc.subsidyInfo.schemeName || '');
                 text = text.replace('{amount}', lastCalc.subsidyInfo.subsidyAmount.toLocaleString() || '');
                 text = text.replace('{cost}', lastCalc.finalCostAfterSubsidy.toLocaleString() || '');
                 text = text.replace('{bankName}', lastCalc.loanInfo.bankName || '');
                 text = text.replace('{tenure}', lastCalc.loanInfo.loanTenure || '');
                 text = text.replace('{emi}', lastCalc.loanInfo.monthlyEMI ? lastCalc.loanInfo.monthlyEMI.toFixed(0).toLocaleString() : '');
            }

            if (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA') {
                element.placeholder = text;
            } else {
                element.innerHTML = text;
            }
        }
    });
}