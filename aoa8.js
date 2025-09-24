let map;
const markers = {};
let routingControl = null;
let knapsackResultCache = null;
let elementToDelete = null; 
let userWaypoints = [];

const STEPS = ['step-1-cargo-input', 'step-2-cargo-result', 'step-3-route-input', 'step-4-final-results'];

function setupEnterKeyNavigation() {
    const container = document.getElementById('step-1-cargo-input');
    container.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
        const allInputs = Array.from(container.querySelectorAll('.input-field'));
        const currentIndex = allInputs.indexOf(e.target);

        if (currentIndex > -1) {
            e.preventDefault();
            const nextIndex = currentIndex + 1;
            if (nextIndex < allInputs.length) {
                allInputs[nextIndex].focus();
            } else {
                if (e.target.closest('.item-row')) {
                    document.getElementById('add-item').click();
                    setTimeout(() => {
                        const newRows = container.querySelectorAll('.item-row');
                        newRows[newRows.length - 1].querySelector('.item-name').focus();
                    }, 50);
                } else {
                     document.getElementById('calculate-cargo-btn').focus();
                }
            }
        }
    });
}

// --- Page Navigation ---
function showStep(stepIdToShow) {
    STEPS.forEach(id => document.getElementById(id).classList.add('hidden'));
    document.getElementById(stepIdToShow).classList.remove('hidden');
    document.getElementById('error-message').classList.add('hidden');
    if (stepIdToShow === 'step-3-route-input' && map) {
        setTimeout(() => map.invalidateSize(), 10);
    }
}

document.getElementById('calculate-cargo-btn').addEventListener('click', handleCalculateCargo);
document.getElementById('proceed-to-route-btn').addEventListener('click', () => showStep('step-3-route-input'));
document.getElementById('back-to-cargo-input-btn').addEventListener('click', () => showStep('step-1-cargo-input'));
document.getElementById('back-to-cargo-result-btn').addEventListener('click', () => showStep('step-2-cargo-result'));
document.getElementById('plan-logistics').addEventListener('click', handleCalculateFinalPlan);
document.getElementById('start-over-btn').addEventListener('click', () => showStep('step-1-cargo-input'));

// --- Map Initialization & Interaction ---
function initMap() {
    map = L.map('map');

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap contributors'
    }).addTo(map);

    map.on('locationfound', function(e) {
        map.setView(e.latlng, 13);
    });

    map.on('locationerror', function(e) {
        console.log("Location error:", e.message);
        // Default to Mumbai if geolocation fails or is denied
        map.setView([19.0760, 72.8777], 12);
    });
    
    // Attempt to get user's location; events will handle success/failure
    map.locate(); 

    map.on('click', onMapClick);

    // Add Geocoder search control
    const geocoder = L.Control.geocoder({
        defaultMarkGeocode: false,
        placeholder: 'Search for a location...'
    }).on('markgeocode', function(e) {
        const latlng = e.geocode.center;
        let name = e.geocode.name.split(',')[0];
        
        let counter = 1;
        let finalName = name;
        while (userWaypoints.some(wp => wp.name === finalName)) {
            finalName = `${name} ${counter}`;
            counter++;
        }
        
        addWaypoint(latlng, finalName);
        map.setView(latlng, 14);
    }).addTo(map);

    routingControl = L.Routing.control({
        router: L.Routing.osrmv1({ serviceUrl: 'https://router.project-osrm.org/route/v1' }),
        lineOptions: { styles: [{color: '#4f46e5', weight: 5, opacity: 0.8}] },
        createMarker: () => null, 
        addWaypoints: false,
        draggableWaypoints: false,
        fitSelectedRoutes: true,
        show: false,
    }).addTo(map);
}
function onMapClick(e) { addWaypoint(e.latlng); }
function addWaypoint(latlng, name = null) {
    const newName = name || `Point ${userWaypoints.length + 1}`;
    userWaypoints.push({ name: newName, latlng: latlng });
    updateRouteDisplay();
}
function removeWaypoint(indexToRemove) {
    showConfirmationModal(`Are you sure you want to remove this point?`, () => {
        userWaypoints.splice(indexToRemove, 1);
        updateRouteDisplay();
    }, 'Remove Point', 'Delete');
}
function updateWaypointName(index, newName) {
    const oldName = userWaypoints[index].name;
    newName = newName.trim();
    if (!newName) {
        showAlertModal("Waypoint name cannot be empty.");
        updateRouteDisplay(); return;
    }
    const isDuplicate = userWaypoints.some((wp, i) => i !== index && wp.name === newName);
    if (isDuplicate) {
        showAlertModal(`The name "${newName}" is already in use. Please choose a unique name.`);
        updateRouteDisplay(); return;
    }
    userWaypoints[index].name = newName;
    if (markers[oldName]) {
        const marker = markers[oldName];
        delete markers[oldName];
        markers[newName] = marker;
        marker.bindPopup(`<b class="text-lg">${newName}</b><br>${index === 0 ? 'Start/End Point' : `Stop Point`}`);
    }
}
function clearAllPoints() {
    if (userWaypoints.length === 0) return;
    showConfirmationModal(`Are you sure you want to clear all points?`, () => {
        userWaypoints = [];
        updateRouteDisplay();
    }, 'Clear All Points', 'Clear');
}
function updateRouteDisplay() {
    for (const key in markers) map.removeLayer(markers[key]);
    Object.keys(markers).forEach(k => delete markers[k]);

    const listElement = document.getElementById('waypoints-list');
    listElement.innerHTML = '';
    
    const tour = solveTSP(userWaypoints);

    tour.forEach((wp, index) => {
        const originalIndex = userWaypoints.findIndex(originalWp => originalWp.name === wp.name);
        const marker = L.marker(wp.latlng).addTo(map);
        const popupLabel = index === 0 ? 'Start/End' : `Stop ${index}`;
        marker.bindPopup(`<b class="text-lg">${wp.name}</b><br>${popupLabel}`);
        markers[wp.name] = marker;

        const listItem = document.createElement('div');
        listItem.className = 'flex items-center justify-between p-2 rounded-md border border-gray-200 waypoint-item space-x-2';
        listItem.innerHTML = `
            <input type="text" value="${wp.name}" onchange="updateWaypointName(${originalIndex}, this.value)" class="input-field text-sm !p-1 flex-grow">
            <span class="text-sm text-gray-500 font-medium flex-shrink-0">${popupLabel}</span>
            <button class="btn btn-secondary !p-0 h-7 w-7 flex-shrink-0 !bg-red-50 hover:!bg-red-100 text-red-500" onclick="removeWaypoint(${originalIndex})">×</button>
        `;
        listElement.appendChild(listItem);
    });

    if (tour.length > 1) {
        const routeWaypoints = tour.map(wp => wp.latlng);
        routeWaypoints.push(tour[0].latlng);
        routingControl.setWaypoints(routeWaypoints);
    } else {
        routingControl.setWaypoints([]);
        if (tour.length === 1) {
            map.panTo(tour[0].latlng);
        }
    }
}

// --- Cargo Input Logic ---
document.getElementById('add-item').addEventListener('click', () => addItemRow());
function addItemRow() {
    const container = document.getElementById('items-container');
    const itemRow = document.createElement('div');
    itemRow.className = 'flex items-center space-x-2 item-row';
    itemRow.innerHTML = `
        <input type="text" class="input-field item-name" placeholder="Item Name">
        <input type="number" class="input-field item-weight" placeholder="Weight (kg)" oninput="this.value = this.value.replace(/[^0-9]/g, '')">
        <input type="number" class="input-field item-value" placeholder="Value ($)" oninput="this.value = this.value.replace(/[^0-9]/g, '')">
        <button class="btn btn-secondary text-red-500 font-bold" onclick="removeItem(this)">×</button>`;
    container.appendChild(itemRow);
}
function removeItem(button) {
    elementToDelete = button.parentElement;
    showConfirmationModal('Are you sure you want to delete this item?', () => { if (elementToDelete) elementToDelete.remove(); }, 'Delete Item', 'Delete');
}

// --- Core Logic Handlers ---
function handleCalculateCargo() {
    // Trigger animation on result cards
    ['knapsack-results-step2'].forEach(id => {
        const el = document.getElementById(id);
        el.classList.remove('visible');
        void el.offsetWidth; // Trigger reflow
    });

    for (const row of document.querySelectorAll('.item-row')) {
        const weightInput = row.querySelector('.item-weight');
        const valueInput = row.querySelector('.item-value');
        if (!weightInput.value.trim()) { showAlertModal('Please enter a weight for all items.'); weightInput.focus(); return; }
        if (!valueInput.value.trim()) { showAlertModal('Please enter a value for all items.'); valueInput.focus(); return; }
    }
    try {
        const capacity = parseInt(document.getElementById('capacity').value);
        if (isNaN(capacity) || capacity <= 0) throw new Error("Vehicle capacity must be a positive number.");
        const items = Array.from(document.querySelectorAll('.item-row')).map(row => {
            const name = row.querySelector('.item-name').value;
            const weight = parseInt(row.querySelector('.item-weight').value);
            const value = parseInt(row.querySelector('.item-value').value);
            if(!name || isNaN(weight) || isNaN(value) || weight <= 0 || value < 0) return null;
            return { name, weight, value };
        }).filter(Boolean);
        if(items.length === 0) throw new Error("Please add at least one valid item.");
        knapsackResultCache = solveKnapsack(capacity, items);
        displayKnapsackResults(knapsackResultCache, 'knapsack-results-step2');
        showStep('step-2-cargo-result');
    } catch (error) {
        displayError(error.message);
    }
}
function handleCalculateFinalPlan() {
     // Trigger animation on result cards
     ['final-knapsack-results', 'dijkstra-results', 'summary-results'].forEach(id => {
        const el = document.getElementById(id);
        el.classList.remove('visible');
        void el.offsetWidth; // Trigger reflow
    });

     try {
        if (!knapsackResultCache) throw new Error("Cargo calculation is missing.");
        if (userWaypoints.length < 2) throw new Error("Please add at least two points to the map.");
        
        const optimizedTour = solveTSP(userWaypoints);
        const stopNodes = optimizedTour.slice(1).map(wp => wp.name);

        const routes = [];
        for (let i = 0; i < userWaypoints.length; i++) {
            for (let j = i + 1; j < userWaypoints.length; j++) {
                const fromWp = userWaypoints[i];
                const toWp = userWaypoints[j];
                const distance = Math.round(fromWp.latlng.distanceTo(toWp.latlng) / 1000);
                routes.push({ from: fromWp.name, to: toWp.name, cost: distance });
            }
        }
        if(routes.length === 0) throw new Error("Could not generate routes.");
        const graph = buildGraph(routes);
        
        const journey = optimizedTour.map(wp => wp.name);
        journey.push(journey[0]);

        const multiStopResult = calculateMultiStopRoute(graph, journey);
        displayKnapsackResults(knapsackResultCache, 'final-knapsack-results');
        displayDijkstraResults(multiStopResult, stopNodes);
        displaySummary(knapsackResultCache, multiStopResult);
        showStep('step-4-final-results');
    } catch (error) {
        displayError(error.message);
    }
}

function calculateMultiStopRoute(graph, journey) {
    let totalPath = [];
    let totalCost = 0;
    for (let i = 0; i < journey.length - 1; i++) {
        const segmentStart = journey[i];
        const segmentEnd = journey[i+1];
        const segmentResult = dijkstra(graph, segmentStart, segmentEnd);
        if (segmentResult.totalCost === Infinity) throw new Error(`Cannot find a path from ${segmentStart} to ${segmentEnd}.`);
        totalCost += segmentResult.totalCost;
        totalPath.push(...(i === 0 ? segmentResult.path : segmentResult.path.slice(1)));
    }
    return { path: totalPath, totalCost: totalCost };
}

document.addEventListener('DOMContentLoaded', () => {
    initMap();
    setupEnterKeyNavigation();
    showStep('step-1-cargo-input');
});

// --- ALGORITHMS ---
function solveTSP(waypoints) {
    if (waypoints.length < 2) return waypoints;

    const tour = [waypoints[0]];
    const unvisited = new Set(waypoints.slice(1));
    let currentPoint = waypoints[0];

    while (unvisited.size > 0) {
        let nearestPoint = null;
        let minDistance = Infinity;

        for (const point of unvisited) {
            const distance = currentPoint.latlng.distanceTo(point.latlng);
            if (distance < minDistance) {
                minDistance = distance;
                nearestPoint = point;
            }
        }
        
        tour.push(nearestPoint);
        unvisited.delete(nearestPoint);
        currentPoint = nearestPoint;
    }

    return tour;
}

function solveKnapsack(capacity, items) {
    const n = items.length;
    const dp = Array(n + 1).fill(0).map(() => Array(capacity + 1).fill(0));
    for (let i = 1; i <= n; i++) {
        const { weight, value } = items[i - 1];
        for (let w = 1; w <= capacity; w++) {
            if (weight <= w) dp[i][w] = Math.max(dp[i - 1][w], value + dp[i - 1][w - weight]);
            else dp[i][w] = dp[i - 1][w];
        }
    }
    let totalValue = dp[n][capacity];
    let remainingCapacity = capacity;
    const selectedItems = [];
    let totalWeight = 0;
    for (let i = n; i > 0 && totalValue > 0; i--) {
        if (totalValue !== dp[i - 1][remainingCapacity]) {
            const item = items[i - 1];
            selectedItems.push(item);
            totalValue -= item.value;
            totalWeight += item.weight;
            remainingCapacity -= item.weight;
        }
    }
    return { totalValue: dp[n][capacity], totalWeight, selectedItems: selectedItems.reverse() };
}
function buildGraph(routes){
    const graph = {};
    routes.forEach(({ from, to, cost }) => {
        if (!graph[from]) graph[from] = {};
        if (!graph[to]) graph[to] = {};
        graph[from][to] = cost;
        graph[to][from] = cost;
    });
    return graph;
}
function dijkstra(graph, startNode, endNode) {
    if (!graph[startNode] || !graph[endNode]) throw new Error(`Location "${startNode}" or "${endNode}" not in routes.`);
    const costs = {}, parents = {}, processed = [];
    Object.keys(graph).forEach(node => { costs[node] = Infinity; parents[node] = null; });
    costs[startNode] = 0;
    let node = findLowestCostNode(costs, processed);
    while (node) {
        let cost = costs[node];
        let neighbors = graph[node];
        for (let n in neighbors) {
            let newCost = cost + neighbors[n];
            if (costs[n] > newCost) {
                costs[n] = newCost;
                parents[n] = node;
            }
        }
        processed.push(node);
        node = findLowestCostNode(costs, processed);
    }
    if (costs[endNode] === Infinity) return { path: [], totalCost: Infinity };
    const path = [];
    let currentNode = endNode;
    while (currentNode) { path.push(currentNode); currentNode = parents[currentNode]; }
    return { path: path.reverse(), totalCost: costs[endNode] };
}
function findLowestCostNode(costs, processed) {
    return Object.keys(costs).reduce((lowest, node) => {
        if (lowest === null || costs[node] < costs[lowest]) { if (!processed.includes(node)) lowest = node; }
        return lowest;
    }, null);
}

// --- UI Display Functions ---
function displayKnapsackResults({ totalValue, totalWeight, selectedItems }, containerId) {
    const container = document.getElementById(containerId);
    let itemsHtml = '<p class="text-sm text-gray-500">No items selected.</p>';
    if (selectedItems.length > 0) {
        itemsHtml = `<ul class="space-y-2 mt-2">${selectedItems.map(item => `<li class="flex justify-between items-center text-sm p-2 bg-gray-50 rounded-md"><span>${item.name}</span><span class="font-medium text-gray-600">Wt: ${item.weight}kg, Val: $${item.value}</span></li>`).join('')}</ul>`;
    }
    container.innerHTML = `
        <h3 class="text-xl font-semibold text-indigo-600">Optimal Cargo Selection</h3>
        <div class="mt-3 text-lg">
            <p><strong>Total Value:</strong> <span class="font-bold text-green-600">$${totalValue}</span></p>
            <p><strong>Total Weight:</strong> ${totalWeight}kg</p>
        </div>
        <h4 class="font-semibold mt-4">Selected Goods:</h4>${itemsHtml}`;
    container.classList.add('visible');
}
function displayDijkstraResults({ path, totalCost }, stopNodes = []) {
    const container = document.getElementById('dijkstra-results');
    let pathHtml = `<p class="text-lg font-bold text-red-500">No path found.</p>`;
    if (totalCost !== Infinity && path.length > 0) {
         pathHtml = `
            <p class="text-lg"><strong>Total Travel Distance:</strong> <span class="font-bold text-red-600">${totalCost} km</span></p>
            <div class="mt-3 flex items-center flex-wrap gap-x-2 text-gray-700">${path.map((node, index) => {
                const isStop = stopNodes.includes(node) && path[0] !== node;
                return `<span class="font-bold text-lg ${isStop ? 'text-purple-600' : 'text-indigo-700'}">${node}</span>
                        ${index < path.length - 1 ? `<span class="text-gray-400">→</span>` : ''}`
            }).join('')}</div>`;
    }
    container.innerHTML = `
        <h3 class="text-xl font-semibold text-indigo-600">Optimized Route</h3>
        <div class="mt-3">${pathHtml}</div>`;
    container.classList.add('visible');
}
function displaySummary(knapsack, dijkstra) {
    const container = document.getElementById('summary-results');
    if(dijkstra.totalCost === Infinity) {
        container.innerHTML = `<h3 class="text-xl font-semibold text-gray-800">Final Analysis</h3><p class="mt-3 text-lg text-center font-semibold text-red-600">Cannot complete analysis because a route could not be found.</p>`;
        container.classList.add('visible'); return;
    }
    container.innerHTML = `
        <h3 class="text-xl font-semibold text-gray-800">Value vs. Distance Analysis</h3>
        <div class="mt-4 grid grid-cols-2 text-center divide-x">
            <div><p class="text-sm text-gray-500">Cargo Value</p><p class="text-2xl font-bold text-green-600">$${knapsack.totalValue}</p></div>
            <div><p class="text-sm text-gray-500">Total Distance</p><p class="text-2xl font-bold text-red-600">${dijkstra.totalCost} km</p></div>
        </div>`;
     container.classList.add('visible');
}
function displayError(message) {
    const errorContainer = document.getElementById('error-message');
    errorContainer.textContent = message;
    errorContainer.classList.remove('hidden');
}

// --- Modal Logic ---
function showAlertModal(message, title = "Input Required") {
    showConfirmationModal(message, () => {}, title, 'OK', true);
}
function showConfirmationModal(message, onConfirmCallback, title = "Confirm Action", confirmText = "Confirm", isAlert = false) {
    const modal = document.getElementById('confirmation-modal');
    document.getElementById('modal-message').textContent = message;
    document.getElementById('modal-title').textContent = title;
    const confirmBtn = document.getElementById('modal-confirm-btn');
    const cancelBtn = document.getElementById('modal-cancel-btn');
    confirmBtn.textContent = confirmText;
    cancelBtn.style.display = isAlert ? 'none' : 'inline-flex';
    const newConfirmBtn = confirmBtn.cloneNode(true);
    confirmBtn.parentNode.replaceChild(newConfirmBtn, confirmBtn);
    newConfirmBtn.onclick = () => { 
        onConfirmCallback();
        hideConfirmationModal();
    };
    cancelBtn.onclick = hideConfirmationModal;
    modal.classList.remove('hidden', 'modal-hidden');
}
function hideConfirmationModal() {
    const modal = document.getElementById('confirmation-modal');
    modal.classList.add('modal-hidden');
    setTimeout(() => { modal.classList.add('hidden'); elementToDelete = null; }, 200);
}