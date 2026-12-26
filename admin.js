// ======================
// LEVELS ADMIN - admin.js
// ======================

// Adding notification badges
function setSectionNotifBadge(sectionKey, count) {
  const badge = document.getElementById(`badge-${sectionKey}`);
  if (!badge) return;

  const num = Number(count || 0);
  if (num > 0) {
    badge.textContent = num > 99 ? "99+" : String(num);
    badge.classList.remove("hidden");
  } else {
    badge.textContent = "0";
    badge.classList.add("hidden");
  }
}

let pendingProductCount = 0;
let pendingShipmentCount = 0;

function syncImageApprovalBadge() {
  const total = Number(pendingProductCount || 0) + Number(pendingShipmentCount || 0);

  setSectionNotifBadge("images", total);

  const counter = document.getElementById("counter-pending-images");
  if (counter) {
    counter.textContent = String(total);
  }

  const indexLabel = document.getElementById("image-approval-index");
  if (indexLabel) {
    indexLabel.textContent = String(total);
  }
}

// --- Helper Function: Generate Unique Transit Code ---
function generateTransitCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = 'LVL-';
  for (let i = 0; i < 6; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

function isCourierTicket(t = {}) {
  return (
    t.category === "courier_tracking" ||
    t.type === "in_transit" ||
    t.type === "arrival"
  );
}

function renderTicketHeader(t = {}) {
  if (!isCourierTicket(t)) {
    return {
      title: t.customerName || "Unnamed User",
      meta: t.customerEmail || "No email on file",
      uidLine: t.userId ? `UID: ${t.userId}` : "",
    };
  }
  const code = t.transitCode || t.shipmentId || "SHIPMENT";
  const eventLabel = (t.type || "tracking").replace("_", " ").toUpperCase();
  return {
    title: `${code} · ${eventLabel}`,
    meta: t.productTitle || "Shipment Ticket",
    uidLine: `Shipment: ${t.shipmentId || "N/A"} • Depot: ${t.destinationDepot || t.destinationCity || "N/A"}`,
  };
}

function renderCourierTrackingSummary(t = {}) {
  if (!isCourierTicket(t)) return "";
  const route = [t.origin, t.destinationDepot || t.destinationCity]
    .filter(Boolean)
    .join(" → ");
  return [
    route ? `Route: ${route}` : null,
    t.courierName ? `Courier: ${t.courierName}` : null,
    t.buyerName ? `Buyer: ${t.buyerName}` : null,
    t.buyerPhone ? `Phone: ${t.buyerPhone}` : null,
  ]
    .filter(Boolean)
    .join(" • ");
}

// --- Firebase Configuration ---
const firebaseConfig = {
  apiKey: "AIzaSyCPUBkJzJhLUVD0qXMg2_tyvsZ9ZxtfWuc",
  authDomain: "levels-ecommerce.firebaseapp.com",
  projectId: "levels-ecommerce",
  storageBucket: "levels-ecommerce.appspot.com",
  messagingSenderId: "637669858543",
  appId: "1:637669858543:web:9f61dafba8842416f58f1a",
  measurementId: "G-RQJSBPTWC9"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
const auth = firebase.auth();

const LIVE_BACKEND_URL = "https://levels-backend-production.up.railway.app";
const EXCLUDE_ADMINS_FROM_CLIENTS = false; // Set to true to hide admin accounts

// --- Utility Functions ---
function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");
  toast.className = `toast-${type} px-6 py-4 rounded-2xl shadow-2xl text-sm font-medium`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.transition = "all 0.3s ease";
    toast.style.opacity = "0";
    toast.style.transform = "translateY(20px)";
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

async function logActivity(action, details) {
  try {
    await db.collection("adminLogs").add({
      action,
      details,
      adminEmail: auth.currentUser?.email || "unknown",
      timestamp: firebase.firestore.FieldValue.serverTimestamp()
    });
  } catch (e) {
    console.warn("Failed to log activity:", e);
  }
}

// --- Authentication ---
async function login() {
  const provider = new firebase.auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    await auth.signInWithPopup(provider);
  } catch (error) {
    console.error("Login Error:", error);
    showToast("Login failed: " + error.message, "error");
  }
}

function logout() {
  if (confirm("Are you sure you want to logout?")) {
    auth.signOut().then(() => {
      showToast("Logged out successfully", "info");
      location.reload();
    });
  }
}

// --- Auth State Listener ---
auth.onAuthStateChanged(async (user) => {
  const overlay = document.getElementById("login-overlay");
  const errorMsg = document.getElementById("login-error");
  const userDisplay = document.getElementById("current-user");

  if (user) {
    const adminDoc = await db.collection("admins").doc(user.uid).get();
    if (adminDoc.exists) {
      overlay.classList.add("hidden");
      userDisplay.textContent = user.displayName || user.email;
      logActivity("Admin Login", user.email);
      startDashboard(adminDoc.data().role);
    } else {
      await auth.signOut();
      errorMsg.classList.remove("hidden");
      errorMsg.textContent = `Access Denied: ${user.email} is not authorized.`;
    }
  } else {
    overlay.classList.remove("hidden");
  }
});
 
// --- Dashboard Initialization ---
function startDashboard(role) {
  loadImagesRealtime();
  loadClientsRealtime();
  updateOverviewStats();
  loadTransactionsRealtime();
  loadTicketsRealtime();
  loadShipmentInspectionsRealtime()

  if (role === "superadmin") {
    // superadmin-specific features
  }
}

// ====================== REAL-TIME ADMIN TICKETS ======================
let adminTicketsUnsub = null;
let adminActiveTicketMessagesUnsub = null;
let selectedAdminTicketId = null;

async function enrichTicketWithAccount(ticketId, ticketData) {
  const docId = ticketId;
  const userId = ticketData.userId || "";
  let userName = (ticketData.userName || "").trim();
  let userEmail = (ticketData.userEmail || "").trim();
  let userPhoto = (ticketData.userPhoto || "").trim();

  const cachedClient = userId && window.clientsById && window.clientsById[userId];
  if (cachedClient) {
    if (!userName) userName = cachedClient.name || "";
    if (!userEmail) userEmail = cachedClient.rawEmail || cachedClient.email || "";
  }

  if ((!userName || !userEmail) && typeof db !== "undefined" && db && userId) {
    try {
      const userSnap = await db.collection("users").doc(userId).get();
      if (userSnap.exists) {
        const u = userSnap.data() || {};
        if (!userName) userName = u.name || u.displayName || u.fullName || "";
        if (!userEmail) userEmail = u.email || "";
        if (!userPhoto) {
          userPhoto =
            u.profilePhoto || u.profilePhotoUrl || u.photoURL || u.avatar || "";
        }
      }
    } catch (_) {}
  }

  const normalized = {
    ...ticketData,
    id: docId,
    userId,
    userName,
    userEmail,
    userPhoto,
  };

  if (isCourierTicket(normalized)) {
    const header = renderTicketHeader(normalized);
    return {
      ...normalized,
      userName: header.title,
      userEmail: header.meta,
      uidLine: header.uidLine,
      trackingSummary: renderCourierTrackingSummary(normalized),
    };
  }

  if (!userName) {
    userName = userEmail ? userEmail.split("@")[0] : "Unnamed User";
  }

  return {
    ...normalized,
    userName,
    userEmail: userEmail || "No email on file",
    uidLine: userId ? `UID: ${userId}` : "",
    trackingSummary: "",
  };
}

function loadTicketsRealtime() {
  const container = document.getElementById("tickets") || document.getElementById("Tickets");
  if (!container) return;

  if (!document.getElementById("tickets-workspace")) {
    container.innerHTML = `
      <div class="mb-6 flex items-center justify-between">
        <div>
          <h2 class="text-3xl font-bold">Support Tickets</h2>
          <p class="text-zinc-400 text-sm mt-1">Live customer chats & courier shipment tracking tickets</p>
        </div>
      </div>
      <div id="tickets-workspace" class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div id="tickets-list" class="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 space-y-2 max-h-[70vh] overflow-y-auto">
          <p class="text-zinc-500 text-sm p-4">Loading tickets...</p>
        </div>
        <div id="ticket-chat-panel" class="lg:col-span-2 bg-zinc-900 border border-zinc-800 rounded-3xl p-5 flex flex-col h-[70vh]">
          <div class="flex-1 flex items-center justify-center text-zinc-500 text-sm">
            Select a ticket on the left to view details or chat in real time
          </div>
        </div>
      </div>
    `;
  }

  if (adminTicketsUnsub) adminTicketsUnsub();

  adminTicketsUnsub = db
    .collection("tickets")
    .orderBy("updatedAt", "desc")
    .onSnapshot(
      async (snapshot) => {
        let unreadTicketsTotal = 0;
        snapshot.forEach((doc) => {
          const data = doc.data() || {};
          unreadTicketsTotal += Number(data.unreadForAdmin || 0);
        });
        setSectionNotifBadge("tickets", unreadTicketsTotal);

        const listEl = document.getElementById("tickets-list");
        if (!listEl) return;

        if (snapshot.empty) {
          listEl.innerHTML = `<p class="text-zinc-500 text-sm p-4">No support tickets yet.</p>`;
          return;
        }

        const resolvedTickets = await Promise.all(
          snapshot.docs.map((doc) => enrichTicketWithAccount(doc.id, doc.data() || {}))
        );

        const items = resolvedTickets.map((t) => {
          const id = t.id;
          const isCourier = isCourierTicket(t);
          const isSelected = selectedAdminTicketId === id;
          const unread = Number(t.unreadForAdmin || 0);
          const status = t.status || "open";

          return `
            <button type="button" onclick="selectAdminTicket('${escapeHtml(id)}')"
                    class="w-full text-left p-3.5 rounded-2xl border transition ${
                      isSelected
                        ? "bg-zinc-800 border-red-500/60"
                        : "bg-zinc-950/70 border-zinc-800 hover:bg-zinc-800/60"
                    }">
              <div class="flex items-center justify-between gap-2">
                <strong class="font-bold text-sm text-white truncate">${escapeHtml(t.userName)}</strong>
                <div class="flex items-center gap-1.5 shrink-0">
                  ${
                    isCourier
                      ? `<span class="px-2 py-0.5 text-[10px] font-bold uppercase rounded-full bg-amber-500/15 text-amber-300">TRACKING</span>`
                      : ""
                  }
                  ${
                    unread > 0
                      ? `<span class="px-2 py-0.5 text-[10px] font-black rounded-full bg-red-600 text-white">${unread}</span>`
                      : ""
                  }
                  <span class="px-2 py-0.5 text-[10px] font-bold uppercase rounded-full ${
                    status === "closed"
                      ? "bg-zinc-800 text-zinc-400"
                      : "bg-emerald-500/15 text-emerald-400"
                  }">${escapeHtml(status)}</span>
                </div>
              </div>
              <p class="text-xs text-zinc-400 truncate mt-1">${escapeHtml(t.userEmail)}</p>
              ${
                t.uidLine
                  ? `<p class="text-[10px] text-zinc-500 font-mono truncate mt-0.5">${escapeHtml(t.uidLine)}</p>`
                  : ""
              }
              <p class="text-xs text-zinc-300 truncate mt-1.5">${escapeHtml(t.lastMessage || "")}</p>
            </button>
          `;
        });

        listEl.innerHTML = items.join("");
      },
      (err) => {
        console.error("Tickets snapshot error:", err);
        showToast("Failed to load tickets: " + err.message, "error");
      }
    );
}

async function selectAdminTicket(ticketId) {
  selectedAdminTicketId = ticketId;
  const panel = document.getElementById("ticket-chat-panel");
  if (!panel) return;

  const ticketDoc = await db.collection("tickets").doc(ticketId).get();
  const rawTicket = ticketDoc.exists ? ticketDoc.data() || {} : {};
  const t = await enrichTicketWithAccount(ticketId, rawTicket);
  const isCourier = isCourierTicket(t);
  const isClosed = (t.status || "open") === "closed";

  await db.collection("tickets").doc(ticketId).set({ unreadForAdmin: 0 }, { merge: true });

  panel.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-zinc-800">
      <div>
        <h3 class="font-bold text-base text-white">${escapeHtml(t.userName)}</h3>
        <p class="text-xs text-zinc-400">${escapeHtml(t.userEmail)}</p>
        ${t.uidLine ? `<p class="text-[10px] text-zinc-500 font-mono mt-0.5">${escapeHtml(t.uidLine)}</p>` : ""}
        ${
          t.trackingSummary
            ? `<p class="text-xs text-amber-300 mt-1.5">${escapeHtml(t.trackingSummary)}</p>`
            : ""
        }
      </div>
      <div class="flex items-center gap-2">
        ${
          t.userId
            ? `<button type="button" onclick="traceTicketUserAccount('${escapeHtml(t.userId)}')"
                       class="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white">
                 View Account
               </button>`
            : ""
        }
        <button type="button" onclick="toggleAdminTicketStatus('${escapeHtml(ticketId)}', '${isClosed ? "open" : "closed"}')"
                class="px-3.5 py-1.5 rounded-xl text-xs font-bold ${
                  isClosed
                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                    : "bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                }">
          ${isClosed ? "Reopen Ticket" : "Close Ticket"}
        </button>
      </div>
    </div>

    <div id="admin-ticket-messages" class="flex-1 overflow-y-auto py-4 space-y-3 text-sm">
      <p class="text-zinc-500 text-xs text-center py-6">Loading conversation...</p>
    </div>

    <form onsubmit="sendAdminTicketReply(event, '${escapeHtml(ticketId)}')"
          class="pt-3 border-t border-zinc-800 flex items-center gap-2">
      <input id="admin-ticket-reply-input" type="text" autocomplete="off"
             placeholder="${isCourier ? "Add an internal tracking note or reply..." : "Write a reply to the customer..."}"
             class="flex-1 bg-zinc-950 border border-zinc-800 focus:border-red-500 rounded-xl px-4 py-2.5 text-sm text-white placeholder-zinc-500 outline-none">
      <button type="submit"
              class="bg-red-600 hover:bg-red-700 text-white font-bold px-5 py-2.5 rounded-xl text-sm transition">
        Reply
      </button>
    </form>
  `;

  if (adminActiveTicketMessagesUnsub) adminActiveTicketMessagesUnsub();

  adminActiveTicketMessagesUnsub = db
    .collection("tickets")
    .doc(ticketId)
    .collection("messages")
    .orderBy("createdAt", "asc")
    .onSnapshot((snap) => {
      const msgBox = document.getElementById("admin-ticket-messages");
      if (!msgBox) return;

      if (snap.empty) {
        const fallback =
          t.lastMessage ||
          (Array.isArray(t.messages) && t.messages.length ? t.messages[t.messages.length - 1].text : "");
        msgBox.innerHTML = fallback
          ? `<div class="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-4 text-zinc-200">
               <p class="text-[10px] uppercase tracking-wider text-amber-400 font-bold mb-1">Latest Event</p>
               <p>${escapeHtml(fallback)}</p>
             </div>`
          : `<p class="text-zinc-500 text-xs text-center py-6">No messages in this ticket yet.</p>`;
        return;
      }

      const html = [];
      snap.forEach((doc) => {
        const m = doc.data() || {};
        const isAdmin = m.senderRole === "admin";
        html.push(`
          <div class="flex flex-col ${isAdmin ? "items-end" : "items-start"}">
            <span class="text-[10px] text-zinc-400 mb-1 px-1">
              ${isAdmin ? escapeHtml(m.senderName || "Admin") : escapeHtml(m.senderName || t.userName)}
            </span>
            <div class="max-w-[78%] rounded-2xl px-4 py-2.5 text-sm ${
              isAdmin
                ? "bg-white text-black font-medium rounded-br-sm"
                : "bg-zinc-800 text-white rounded-bl-sm"
            }">
              ${escapeHtml(m.text || "")}
            </div>
          </div>
        `);
      });

      msgBox.innerHTML = html.join("");
      msgBox.scrollTop = msgBox.scrollHeight;
    });
}

async function sendAdminTicketReply(event, ticketId) {
  event.preventDefault();
  const input = document.getElementById("admin-ticket-reply-input");
  const text = input ? input.value.trim() : "";
  if (!text) return;

  try {
    const adminUser = auth.currentUser;
    const adminName = (adminUser && (adminUser.displayName || adminUser.email)) || "Support Agent";

    await db.collection("tickets").doc(ticketId).set(
      {
        status: "open",
        lastMessage: text,
        lastSender: "admin",
        unreadForUser: firebase.firestore.FieldValue.increment(1),
        unreadForAdmin: 0,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      },
      { merge: true }
    );

    await db.collection("tickets").doc(ticketId).collection("messages").add({
      senderId: adminUser ? adminUser.uid : "admin",
      senderRole: "admin",
      senderName: adminName,
      text,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    if (input) input.value = "";
    logActivity("Ticket Reply", `Replied to ticket ${ticketId}`);
  } catch (err) {
    console.error("Failed to send reply:", err);
    showToast("Reply failed: " + err.message, "error");
  }
}

async function toggleAdminTicketStatus(ticketId, nextStatus) {
  try {
    await db.collection("tickets").doc(ticketId).set(
      {
        status: nextStatus,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      },
      { merge: true }
    );
    showToast(`Ticket marked as ${nextStatus}`, "success");
    selectAdminTicket(ticketId);
  } catch (err) {
    showToast("Could not update ticket status: " + err.message, "error");
  }
}

// --- Tab Navigation ---
function switchTab(tabId) {
  document.querySelectorAll(".tab-content").forEach((tab) => {
    tab.classList.add("hidden");
  });
  const activeTab = document.getElementById(tabId);
  if (activeTab) activeTab.classList.remove("hidden");

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    const isActive = btn.getAttribute("onclick").includes(tabId);
    btn.classList.toggle("active", isActive);
  });
}

// --- Mobile Sidebar Toggle ---
function toggleMenu() {
  const sidebar = document.getElementById("sidebar");
  if (sidebar) sidebar.classList.toggle("hidden");
}

// --- Clients Loading & Merge ---
async function fetchAuthUsersLive() {
  const currentUser =
    auth.currentUser ||
    (await new Promise((resolve) => {
      const unsub = auth.onAuthStateChanged((user) => {
        unsub();
        resolve(user);
      });
    }));

  if (!currentUser) return [];

  const token = await currentUser.getIdToken();
  const res = await fetch(`${LIVE_BACKEND_URL}/api/admin/auth-users`, {
    headers: { Authorization: `Bearer ${token}` }
  });

  if (!res.ok) {
    throw new Error(`Backend responded with ${res.status}`);
  }

  const data = await res.json();
  return data.users || [];
}

function updateTotalUsersCount(count) {
  const totalUsersEl = document.getElementById("total-users");
  if (totalUsersEl) {
    totalUsersEl.textContent = Number(count || 0).toLocaleString();
  }
}

window.productsBySellerId = window.productsBySellerId || {};
window.allAdminProducts = window.allAdminProducts || [];
window.clientsById = window.clientsById || {};

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getClientField(data, keys, fallback = "") {
  for (const key of keys) {
    if (
      data &&
      data[key] !== undefined &&
      data[key] !== null &&
      String(data[key]).trim() !== ""
    ) {
      return data[key];
    }
  }
  return fallback;
}

function getProductImages(product) {
  if (Array.isArray(product.images) && product.images.length > 0) return product.images;
  if (Array.isArray(product.imageUrls) && product.imageUrls.length > 0) return product.imageUrls;
  const single =
    product.image || product.imageUrl || product.photo || product.thumbnail || "";
  return single ? [single] : [];
}

function getClientProducts(client) {
  const byId = (window.productsBySellerId && window.productsBySellerId[client.id]) || [];
  if (byId.length > 0) return byId;

  const clientEmail = (client.rawEmail || client.email || "").toLowerCase();
  if (!clientEmail || !Array.isArray(window.allAdminProducts)) return [];

  return window.allAdminProducts.filter(
    (p) => (p.sellerEmail || "").toLowerCase() === clientEmail
  );
}

function indexAdminProducts(productDocs) {
  const bySeller = {};
  const all = [];

  (productDocs || []).forEach((doc) => {
    const data = doc.data ? doc.data() || {} : doc || {};
    const item = { id: doc.id, ...data };
    all.push(item);

    if (data.sellerId) {
      bySeller[data.sellerId] = bySeller[data.sellerId] || [];
      bySeller[data.sellerId].push(item);
    }
  });

  window.allAdminProducts = all;
  window.productsBySellerId = bySeller;
}

function loadClientsRealtime() {
  const listContainer = document.getElementById("clients-list");
  if (!listContainer) return;

  let authUsersMap = new Map();
  let firestoreUsersMap = new Map();
  let productSellersMap = new Map();

  function renderMerged() {
    const merged = new Map(authUsersMap);

    firestoreUsersMap.forEach((u, id) => {
      const existing = merged.get(id) || {};
      merged.set(id, {
        ...existing,
        ...u,
        name: u.name || existing.name || "Unnamed User",
        email: u.email || existing.email || "",
        rawEmail: u.rawEmail || existing.rawEmail || "",
        phone: u.phone || existing.phone || "",
        rawData: u.rawData || existing.rawData || u,
        isAdmin: Boolean(existing.isAdmin)
      });
    });

    productSellersMap.forEach((seller, id) => {
      if (!merged.has(id)) {
        merged.set(id, { ...seller, isAdmin: false });
      }
    });

    let clients = Array.from(merged.values());
    if (typeof EXCLUDE_ADMINS_FROM_CLIENTS !== "undefined" && EXCLUDE_ADMINS_FROM_CLIENTS) {
      clients = clients.filter((c) => !c.isAdmin);
    }

    allClientsCache = clients;
    if (typeof updateTotalUsersCount === "function") {
      updateTotalUsersCount(allClientsCache.length);
    }
    renderClientsList(allClientsCache);
  }

  fetchAuthUsersLive()
    .then((authUsers) => {
      authUsersMap = new Map();
      authUsers.forEach((u) => authUsersMap.set(u.id, { ...u, rawData: u.rawData || u }));
      renderMerged();
    })
    .catch((err) => {
      console.warn("Could not load Auth users from backend:", err);
      renderMerged();
    });

  db.collection("users").onSnapshot(
    (snapshot) => {
      firestoreUsersMap = new Map();
      snapshot.forEach((doc) => {
        const data = doc.data() || {};
        firestoreUsersMap.set(doc.id, {
          id: doc.id,
          name: data.name || data.displayName || data.fullName || "",
          email: (data.email || "").toLowerCase(),
          phone: data.phone || data.phoneNumber || "",
          rawEmail: data.email || "",
          rawData: data
        });
      });
      renderMerged();
    },
    (error) => {
      console.error("Error loading users:", error);
    }
  );

  db.collection("products").onSnapshot(
    (snapshot) => {
      indexAdminProducts(snapshot.docs);

      productSellersMap = new Map();
      snapshot.forEach((doc) => {
        const d = doc.data() || {};
        if (d.sellerId && !productSellersMap.has(d.sellerId)) {
          productSellersMap.set(d.sellerId, {
            id: d.sellerId,
            name: d.sellerName || "Unknown Seller",
            email: (d.sellerEmail || "").toLowerCase(),
            rawEmail: d.sellerEmail || "",
            phone: "",
            rawData: d
          });
        }
      });
      renderMerged();
    },
    (error) => {
      console.error("Error loading product sellers:", error);
    }
  );
}

function renderClientsList(clients) {
  const listContainer = document.getElementById("clients-list");
  if (!listContainer) return;

  window.clientsById = window.clientsById || {};

  if (!clients || clients.length === 0) {
    listContainer.innerHTML = `
      <div class="p-10 bg-zinc-900/30 border border-dashed border-zinc-800 rounded-3xl text-center">
        <p class="text-zinc-500 text-lg">No clients found.</p>
      </div>`;
    return;
  }

  listContainer.innerHTML = clients
    .map((client) => {
      window.clientsById[client.id] = client;

      const raw = client.rawData || client;
      const displayName = client.name || "Unnamed User";
      const rawEmail = client.rawEmail || "";
      const profilePhoto = getClientField(raw, [
        "profilePhoto",
        "profilePhotoUrl",
        "photoURL",
        "avatar",
        "profileImage"
      ]);
      const nationalIdPhoto = getClientField(raw, [
        "nationalIdPhoto",
        "nationalIdUrl",
        "idPhoto",
        "idImage",
        "idCardUrl"
      ]);
      const idNumber = getClientField(raw, [
        "idNumber",
        "nationalId",
        "nationalIdNumber",
        "idNo"
      ]);
      const location = getClientField(raw, [
        "location",
        "address",
        "city",
        "district",
        "region"
      ]);

      const safeIdAttr = escapeHtml(client.id || "");
      const safeEmailAttr = escapeHtml(rawEmail);
      const initial = escapeHtml((displayName || rawEmail || "U").charAt(0).toUpperCase());
      const shortUid = escapeHtml(String(client.id || "").substring(0, 8));

      return `
        <div onclick="openClientDetails('${safeIdAttr}')"
             role="button"
             tabindex="0"
             onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openClientDetails('${safeIdAttr}');}"
             class="bg-zinc-900 p-6 rounded-[2rem] border border-zinc-800 flex flex-col md:flex-row justify-between items-start md:items-center gap-6 transition-all hover:border-zinc-700 cursor-pointer">
          <div class="flex items-center gap-4">
            ${
              profilePhoto
                ? `<img src="${escapeHtml(profilePhoto)}"
                        alt="${escapeHtml(displayName)}"
                        class="w-14 h-14 rounded-2xl object-cover border border-zinc-700 flex-shrink-0">`
                : `<div class="w-14 h-14 bg-red-600/10 rounded-2xl flex items-center justify-center text-red-600 text-2xl font-black flex-shrink-0">
                     ${initial}
                   </div>`
            }
            <div>
              <h3 class="text-white font-bold text-xl">${escapeHtml(displayName)}</h3>
              <p class="text-zinc-400 text-sm">${rawEmail ? escapeHtml(rawEmail) : "No email"}</p>
              ${client.phone ? `<p class="text-zinc-500 text-xs mt-0.5">${escapeHtml(client.phone)}</p>` : ""}
              <div class="flex flex-wrap gap-2 mt-1.5">
                <span class="text-[9px] bg-zinc-800 text-zinc-400 px-2 py-0.5 rounded-full uppercase font-bold tracking-tighter">
                  UID: ${shortUid}...
                </span>
                ${
                  client.isAdmin
                    ? `<span class="text-[9px] bg-red-600/20 text-red-400 px-2 py-0.5 rounded-full uppercase font-bold tracking-tighter">
                         Admin
                       </span>`
                    : ""
                }
                ${location ? `<span class="text-[10px] bg-zinc-800 text-zinc-300 px-2.5 py-0.5 rounded-full">${escapeHtml(location)}</span>` : ""}
                ${idNumber ? `<span class="text-[10px] bg-zinc-800 text-zinc-300 px-2.5 py-0.5 rounded-full">ID: ${escapeHtml(idNumber)}</span>` : ""}
                ${nationalIdPhoto ? `<span class="text-[10px] bg-emerald-500/10 text-emerald-400 px-2.5 py-0.5 rounded-full">ID Photo Uploaded</span>` : ""}
              </div>
            </div>
          </div>

          <button type="button"
                  data-user-id="${safeIdAttr}"
                  data-user-email="${safeEmailAttr}"
                  onclick="event.stopPropagation(); prepareAdminMessage(this.dataset.userId, this.dataset.userEmail)"
                  class="w-full md:w-auto bg-red-600 hover:bg-red-700 text-white px-8 py-4 rounded-2xl font-black transition-all active:scale-95 shadow-lg shadow-red-900/20">
            MESSAGE CLIENT
          </button>
        </div>
      `;
    })
    .join("");
}

function ensureClientDetailsModal() {
  let modal = document.getElementById("client-details-modal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "client-details-modal";
    modal.className =
      "fixed inset-0 bg-black/85 z-[950] hidden items-center justify-center p-4 backdrop-blur-md";
    modal.onclick = (e) => {
      if (e.target === modal) closeClientDetails();
    };
    document.body.appendChild(modal);
  }
  return modal;
}

function closeClientDetails() {
  const modal = document.getElementById("client-details-modal");
  if (!modal) return;
  modal.classList.add("hidden");
  modal.style.display = "none";
  document.body.style.overflow = "";
}

async function openClientDetails(clientId) {
  const client = window.clientsById && window.clientsById[clientId];
  if (!client) return;

  const raw = client.rawData || client;
  const displayName = client.name || "Unnamed User";
  const rawEmail = client.rawEmail || "No email";
  const phone = client.phone || "No phone";
  const profilePhoto = getClientField(raw, [
    "profilePhoto",
    "profilePhotoUrl",
    "photoURL",
    "avatar",
    "profileImage"
  ]);
  const nationalIdPhoto = getClientField(raw, [
    "nationalIdPhoto",
    "nationalIdUrl",
    "idPhoto",
    "idImage",
    "idCardUrl"
  ]);
  const idNumber = getClientField(
    raw,
    ["idNumber", "nationalId", "nationalIdNumber", "idNo"],
    "Not provided"
  );
  const location = getClientField(
    raw,
    ["location", "address", "city", "district", "region"],
    "Not provided"
  );

  const modal = ensureClientDetailsModal();
  modal.innerHTML = `
    <div class="bg-zinc-900 border border-zinc-800 rounded-[2rem] w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 md:p-8 text-white relative shadow-2xl">
      <div class="flex items-start justify-between gap-4 border-b border-zinc-800 pb-5">
        <div class="flex items-center gap-4">
          ${
            profilePhoto
              ? `<img src="${escapeHtml(profilePhoto)}"
                      alt="${escapeHtml(displayName)}"
                      onclick='openAdminSlideshow(${escapeHtml(JSON.stringify([profilePhoto]))})'
                      class="w-20 h-20 rounded-2xl object-cover border border-zinc-700 cursor-pointer hover:opacity-90">`
              : `<div class="w-20 h-20 rounded-2xl bg-red-600/10 text-red-500 flex items-center justify-center text-3xl font-black">
                   ${escapeHtml(displayName.charAt(0).toUpperCase())}
                 </div>`
          }
          <div>
            <h2 class="text-2xl font-black">${escapeHtml(displayName)}</h2>
            <p class="text-zinc-400 text-sm">${escapeHtml(rawEmail)}</p>
            <p class="text-zinc-500 text-xs mt-1">${escapeHtml(phone)} · UID: ${escapeHtml(client.id)}</p>
          </div>
        </div>
        <button type="button" onclick="closeClientDetails()" class="text-zinc-400 hover:text-white text-3xl leading-none px-2">×</button>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
        <div class="bg-zinc-950/70 border border-zinc-800/80 rounded-2xl p-4">
          <p class="text-xs uppercase tracking-wider text-zinc-500 font-bold">National ID Number</p>
          <p class="text-base font-semibold text-white mt-1">${escapeHtml(idNumber)}</p>
        </div>
        <div class="bg-zinc-950/70 border border-zinc-800/80 rounded-2xl p-4">
          <p class="text-xs uppercase tracking-wider text-zinc-500 font-bold">Location</p>
          <p class="text-base font-semibold text-white mt-1">${escapeHtml(location)}</p>
        </div>
      </div>

      <div class="mt-6">
        <p class="text-xs uppercase tracking-wider text-zinc-500 font-bold mb-2">National ID Photo</p>
        ${
          nationalIdPhoto
            ? `<div class="bg-zinc-950/70 border border-zinc-800 rounded-2xl p-3 flex flex-col sm:flex-row items-center gap-4">
                 <img src="${escapeHtml(nationalIdPhoto)}"
                      alt="National ID for ${escapeHtml(displayName)}"
                      onclick='openAdminSlideshow(${escapeHtml(JSON.stringify([nationalIdPhoto]))})'
                      class="w-full sm:w-56 h-36 object-cover rounded-xl border border-zinc-800 cursor-pointer hover:opacity-90">
                 <div class="text-sm text-zinc-400">
                   <p class="text-white font-semibold">ID Document Attached</p>
                   <p class="text-xs text-zinc-500 mt-1">Click the image to view full screen.</p>
                 </div>
               </div>`
            : `<div class="bg-zinc-950/50 border border-dashed border-zinc-800 rounded-2xl p-5 text-sm text-zinc-500">
                 No National ID photo on file.
               </div>`
        }
      </div>

      <div class="mt-7">
        <div class="flex items-center justify-between mb-3">
          <h3 class="text-sm uppercase tracking-wider text-zinc-400 font-bold">Products Selling</h3>
          <span id="client-products-count" class="text-xs text-zinc-500">Loading...</span>
        </div>
        <div id="client-details-products" class="space-y-2.5">
          <div class="p-4 bg-zinc-950/60 border border-zinc-800 rounded-2xl text-sm text-zinc-500">
            Loading products...
          </div>
        </div>
      </div>

      <div class="mt-7">
        <div class="flex items-center justify-between mb-3">
          <h3 class="text-sm uppercase tracking-wider text-zinc-400 font-bold">Transactions</h3>
          <span id="client-tx-count" class="text-xs text-zinc-500">Loading...</span>
        </div>
        <div id="client-details-transactions" class="space-y-2.5">
          <div class="p-4 bg-zinc-950/60 border border-zinc-800 rounded-2xl text-sm text-zinc-500">
            Loading transactions...
          </div>
        </div>
      </div>

      <div class="mt-7 pt-5 border-t border-zinc-800 flex flex-wrap justify-end gap-3">
        <button type="button" onclick="closeClientDetails()" class="px-5 py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm font-bold">
          Close
        </button>
        <button type="button"
                data-user-id="${escapeHtml(client.id)}"
                data-user-email="${escapeHtml(client.rawEmail || "")}"
                onclick="closeClientDetails(); prepareAdminMessage(this.dataset.userId, this.dataset.userEmail)"
                class="px-6 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-sm font-black">
          MESSAGE CLIENT
        </button>
      </div>
    </div>
  `;

  modal.classList.remove("hidden");
  modal.style.display = "flex";
  document.body.style.overflow = "hidden";

  await Promise.all([
    loadClientProductsForModal(client),
    loadClientTransactionsForModal(client)
  ]);
}

async function loadClientProductsForModal(client) {
  const container = document.getElementById("client-details-products");
  const countEl = document.getElementById("client-products-count");
  if (!container) return;

  let products = getClientProducts(client);

  if (products.length === 0) {
    try {
      const snap = await db
        .collection("products")
        .where("sellerId", "==", client.id)
        .limit(30)
        .get();
      products = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch (err) {
      console.error("Error loading client products:", err);
      if (countEl) countEl.textContent = "Error";
      container.innerHTML = `
        <div class="p-4 bg-red-500/10 border border-red-500/20 rounded-2xl text-sm text-red-400">
          Could not load products: ${escapeHtml(err.message)}
        </div>`;
      return;
    }
  }

  if (countEl) {
    countEl.textContent = `${products.length} ${products.length === 1 ? "item" : "items"}`;
  }

  if (products.length === 0) {
    container.innerHTML = `
      <div class="p-4 bg-zinc-950/60 border border-zinc-800 rounded-2xl text-sm text-zinc-500">
        This client is not currently selling any products.
      </div>`;
    return;
  }

  container.innerHTML = products
    .map((product) => {
      const imgs = getProductImages(product);
      const thumb = imgs[0] || "";
      const title = product.name || product.title || product.productName || `Product ${product.id}`;
      const price = product.price ?? product.amount ?? "";
      const status = product.status || product.approvalStatus || "";
      const safeSlidesJson = escapeHtml(JSON.stringify(imgs));

      return `
        <div class="p-3.5 bg-zinc-950/80 border border-zinc-800 rounded-2xl flex items-center justify-between gap-4">
          <div class="flex items-center gap-3.5 min-w-0">
            ${
              thumb
                ? `<img src="${escapeHtml(thumb)}"
                        alt="${escapeHtml(title)}"
                        onclick='openAdminSlideshow(${safeSlidesJson})'
                        class="w-14 h-14 rounded-xl object-cover border border-zinc-800 flex-shrink-0 cursor-pointer hover:opacity-90">`
                : `<div class="w-14 h-14 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-500 text-xs font-bold flex-shrink-0">
                     No Img
                   </div>`
            }
            <div class="min-w-0">
              <p class="text-sm font-bold text-white truncate">${escapeHtml(title)}</p>
              <p class="text-xs text-zinc-500 truncate">
                ID: ${escapeHtml(product.id)}${status ? ` · Status: ${escapeHtml(status)}` : ""}
              </p>
            </div>
          </div>
          ${
            price !== ""
              ? `<p class="text-sm font-black text-white flex-shrink-0">${escapeHtml(price)}</p>`
              : ""
          }
        </div>
      `;
    })
    .join("");
}

async function loadClientTransactionsForModal(client) {
  const container = document.getElementById("client-details-transactions");
  const countEl = document.getElementById("client-tx-count");
  if (!container) return;

  try {
    // Adjust collection/field names below if your transactions collection or user field differs
    const snap = await db
      .collection("transactions")
      .where("userId", "==", client.id)
      .limit(25)
      .get();
    const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

    if (countEl) countEl.textContent = `${docs.length} found`;

    if (docs.length === 0) {
      container.innerHTML = `
        <div class="p-4 bg-zinc-950/60 border border-zinc-800 rounded-2xl text-sm text-zinc-500">
          No transactions found for this client.
        </div>`;
      return;
    }

    container.innerHTML = docs
      .map((tx) => {
        const amount = tx.amount ?? tx.total ?? "";
        const status = tx.status || "Completed";
        const ref = tx.reference || tx.txRef || tx.id;
        return `
          <div class="p-4 bg-zinc-950/80 border border-zinc-800 rounded-2xl flex items-center justify-between gap-4">
            <div>
              <p class="text-sm font-bold text-white">${escapeHtml(tx.description || tx.title || `Transaction ${ref}`)}</p>
              <p class="text-xs text-zinc-500">Ref: ${escapeHtml(ref)} · Status: ${escapeHtml(status)}</p>
            </div>
            ${amount !== "" ? `<p class="text-sm font-black text-emerald-400">${escapeHtml(amount)}</p>` : ""}
          </div>
        `;
      })
      .join("");
  } catch (err) {
    console.error("Error loading client transactions:", err);
    if (countEl) countEl.textContent = "Error";
    container.innerHTML = `
      <div class="p-4 bg-red-500/10 border border-red-500/20 rounded-2xl text-sm text-red-400">
        Could not load transactions: ${escapeHtml(err.message)}
      </div>`;
  }
}

// --- Utility Functions ---
function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");

  const toast = document.createElement("div");
  toast.className = `toast-${type} px-6 py-4 rounded-2xl shadow-2xl text-sm font-medium`;
  toast.textContent = message;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.transition = "all 0.3s ease";
    toast.style.opacity = "0";
    toast.style.transform = "translateY(20px)";
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

async function logActivity(action, details) {
  try {
    await db.collection("adminLogs").add({
      action,
      details,
      adminEmail: auth.currentUser?.email || "unknown",
      timestamp: firebase.firestore.FieldValue.serverTimestamp()
    });
  } catch (e) {
    console.warn("Failed to log activity:", e);
  }
}

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// --- Authentication ---
async function login() {
  const provider = new firebase.auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  try {
    await auth.signInWithPopup(provider);
  } catch (error) {
    console.error("Login Error:", error);
    showToast("Login failed: " + error.message, "error");
  }
}

function logout() {
  if (confirm("Are you sure you want to logout?")) {
    auth.signOut().then(() => {
      showToast("Logged out successfully", "info");
      location.reload();
    });
  }
}

// --- Auth State Listener ---
auth.onAuthStateChanged(async (user) => {
  const overlay = document.getElementById("login-overlay");
  const errorMsg = document.getElementById("login-error");
  const userDisplay = document.getElementById("current-user");

  if (user) {
    const adminDoc = await db.collection("admins").doc(user.uid).get();

    if (adminDoc.exists) {
      overlay.classList.add("hidden");
      userDisplay.textContent = user.displayName || user.email;

      logActivity("Admin Login", user.email);
      startDashboard(adminDoc.data().role);
    } else {
      await auth.signOut();
      errorMsg.classList.remove("hidden");
      errorMsg.textContent = `Access Denied: ${user.email} is not authorized.`;
    }
  } else {
    overlay.classList.remove("hidden");
  }
});


// --- Tab Navigation ---
function switchTab(tabId) {
  document.querySelectorAll(".tab-content").forEach((tab) => {
    tab.classList.add("hidden");
  });

  const activeTab = document.getElementById(tabId);
  if (activeTab) activeTab.classList.remove("hidden");

  // Update active button styling
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    // This checks if the button's onclick contains the tabId string
    const isActive = btn.getAttribute("onclick").includes(tabId);
    btn.classList.toggle("active", isActive);
  });
}

// --- Mobile Sidebar Toggle ---
function toggleMenu() {
  const sidebar = document.getElementById("sidebar");

  // This toggles the 'hidden' class that Tailwind uses
  if (sidebar.classList.contains("hidden")) {
    sidebar.classList.remove("hidden");
    // Ensure it covers the screen on mobile
    sidebar.classList.add("fixed", "inset-0", "w-full");
  } else {
    sidebar.classList.add("hidden");
    sidebar.classList.remove("fixed", "inset-0", "w-full");
  }
}

// Close sidebar automatically when a tab is clicked (for mobile UX)
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (window.innerWidth < 1024) { // 1024px is the 'lg' breakpoint in Tailwind
      document.getElementById("sidebar").classList.add("hidden");
    }
  });
});

// --- Image Approval Logic ---

function loadImagesRealtime() {
  db.collection("products")
    .where("status", "==", "pending")
    .onSnapshot((snapshot) => {
      const queueContainer = document.getElementById("image-queue");
      const counter = document.getElementById("counter-pending-images");

      pendingProductCount = snapshot.size;
      if (counter) counter.innerText = pendingProductCount + pendingShipmentCount;
      syncImageApprovalBadge();

      if (!queueContainer) return;

      // Ensure a dedicated slot for listing cards so shipment inspection cards aren't wiped
      let productsSlot = document.getElementById("product-approval-list");
      if (!productsSlot) {
        productsSlot = document.createElement("div");
        productsSlot.id = "product-approval-list";
        productsSlot.className = "space-y-6";
        queueContainer.prepend(productsSlot);
      }

      if (snapshot.empty) {
        productsSlot.innerHTML = `
          <div class="text-center py-12 bg-zinc-900/50 rounded-3xl border border-dashed border-zinc-800">
            <p class="text-zinc-500">No product listing images pending approval.</p>
          </div>`;
        return;
      }

      const cardsHtml = snapshot.docs
        .map((doc) => {
          const product = doc.data();
          const productId = doc.id;
          const images = product.images || [];
          const imagesJson = JSON.stringify(images).replace(/"/g, "&quot;");

          return `
            <div data-product-card="${escapeHtml(productId)}"
                 class="bg-zinc-900 border border-zinc-800 rounded-3xl overflow-hidden flex flex-col md:flex-row gap-6 p-6 hover:border-zinc-700 transition-colors group">
              <div class="w-full md:w-64 h-64 flex-shrink-0 relative cursor-zoom-in overflow-hidden rounded-2xl"
                   onclick="openAdminSlideshow(${imagesJson})">
                <img src="${images[0] || "placeholder.jpg"}"
                     class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" alt="Product">
                <div class="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  <span class="bg-white/10 backdrop-blur-md px-4 py-2 rounded-full text-xs font-bold border border-white/20">VIEW ${images.length} PHOTOS</span>
                </div>
              </div>

              <div class="flex-1 flex flex-col justify-between">
                <div>
                  <div class="flex justify-between items-start mb-2">
                    <h3 class="text-xl font-bold text-white">${escapeHtml(product.title || "")}</h3>
                    <span class="bg-red-500/10 text-red-500 text-[10px] font-bold px-2 py-1 rounded-full uppercase tracking-widest">Pending</span>
                  </div>
                  <p class="text-zinc-400 text-sm line-clamp-2 mb-4">${escapeHtml(product.description || "")}</p>

                  <div class="grid grid-cols-2 gap-4 text-xs">
                    <div class="bg-zinc-950/50 p-3 rounded-xl border border-zinc-800">
                      <p class="text-zinc-500 uppercase font-bold text-[9px]">Price</p>
                      <p class="text-white font-mono text-sm">MWK ${Number(product.price || 0).toLocaleString()}</p>
                    </div>
                    <div class="bg-zinc-950/50 p-3 rounded-xl border border-zinc-800">
                      <p class="text-zinc-500 uppercase font-bold text-[9px]">Seller</p>
                      <p class="text-white text-sm">${escapeHtml(product.sellerName || "Anonymous")}</p>
                    </div>
                  </div>
                </div>

                <div class="flex gap-3 mt-6">
                  <button onclick="processApproval('${productId}', 'approved', '${product.sellerId || ""}')"
                          class="flex-1 bg-white text-black font-bold py-3 rounded-xl hover:bg-green-500 hover:text-white transition-all active:scale-95">
                    Approve
                  </button>

                  <button onclick="processApproval('${productId}', 'rejected', '${product.sellerId || ""}')"
                          class="px-6 bg-zinc-800 text-zinc-400 font-bold py-3 rounded-xl hover:bg-red-600 hover:text-white transition-all">
                    Reject
                  </button>
                </div>

                <div class="mt-3">
                  <input id="approval-msg-${productId}"
                         type="text"
                         placeholder="Write message to client (reason for approval or rejection)..."
                         class="w-full bg-zinc-950 border border-zinc-800 focus:border-red-600 rounded-xl px-4 py-2.5 text-xs text-white placeholder-zinc-600 outline-none">
                </div>
              </div>
            </div>
          `;
        })
        .join("");

      productsSlot.innerHTML = cardsHtml;
    });
}

function loadShipmentInspectionsRealtime() {
  db.collection("shipments")
    .where("status", "in", ["waiting_to_be_shipped", "inspection", "dropped_off"])
    .onSnapshot(
      (snapshot) => {
        const pendingDocs = snapshot.docs.filter((doc) => {
          const s = doc.data() || {};
          const isPending = !s.approvalStatus || s.approvalStatus === "pending";
          const photos = Array.isArray(s.inspectionPhotos) ? s.inspectionPhotos : [];
          return isPending && photos.length > 0;
        });

        pendingShipmentCount = pendingDocs.length;
        syncImageApprovalBadge();

        const container =
          document.getElementById("shipment-inspection-queue") ||
          document.getElementById("image-queue");
        if (!container) return;

        // Only remove previous shipment cards so #product-approval-list stays intact
        container
          .querySelectorAll("[data-shipment-card]")
          .forEach((el) => el.remove());

        // Render in reverse so prepending preserves Firestore order
        [...pendingDocs].reverse().forEach((doc, idxFromEnd) => {
          const s = doc.data() || {};
          const photos = Array.isArray(s.inspectionPhotos) ? s.inspectionPhotos : [];
          const queueNumber = pendingDocs.length - idxFromEnd;
          const photosJson = JSON.stringify(photos).replace(/"/g, "&quot;");
          const safeDocId = escapeHtml(doc.id);

          const card = document.createElement("div");
          card.setAttribute("data-shipment-card", doc.id);
          card.className =
            "bg-zinc-900 border border-amber-500/40 rounded-3xl p-6 flex flex-col md:flex-row gap-6";

          card.innerHTML = `
            <div class="w-full md:w-64 h-64 shrink-0 overflow-hidden rounded-2xl cursor-zoom-in"
                 onclick="openAdminSlideshow(${photosJson})">
              <img src="${escapeHtml(photos[0])}" class="w-full h-full object-cover" alt="Inspection photo">
            </div>
            <div class="flex-1 flex flex-col justify-between">
              <div>
                <div class="flex justify-between items-start gap-2 mb-2">
                  <h3 class="text-xl font-bold text-white">
                    Courier Inspection: ${escapeHtml(s.transitCode || doc.id)}
                  </h3>
                  <span class="bg-amber-500/15 text-amber-400 text-xs font-bold px-2.5 py-1 rounded-full uppercase">
                    Pending #${queueNumber} of ${pendingDocs.length}
                  </span>
                </div>
                <p class="text-zinc-400 text-sm mb-3">
                  ${escapeHtml(s.productTitle || "Shipment")} • ${photos.length} photos
                </p>
                <p class="text-xs text-zinc-500">
                  Origin: ${escapeHtml(s.origin || "N/A")} → Depot: ${escapeHtml(s.destinationDepot || s.destinationCity || "N/A")}
                </p>

                <input id="inspection-reason-${safeDocId}"
                       type="text"
                       placeholder="Required if rejecting (e.g. blurry back photo, retake inspection)..."
                       class="w-full bg-zinc-950 border border-zinc-800 focus:border-red-500 rounded-xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 outline-none mt-4">
              </div>
              <div class="flex gap-3 mt-5">
                <button type="button"
                        onclick="processShipmentInspection('${safeDocId}', 'approved')"
                        class="flex-1 bg-emerald-500 text-black font-bold py-3 rounded-xl">
                  Approve Inspection
                </button>
                <button type="button"
                        onclick="processShipmentInspection('${safeDocId}', 'rejected')"
                        class="px-6 bg-zinc-800 text-red-400 font-bold py-3 rounded-xl">
                  Reject
                </button>
              </div>
            </div>
          `;
          container.prepend(card);
        });
      },
      (err) => {
        console.error("Shipment inspections snapshot error:", err);
        if (typeof showToast === "function") {
          showToast("Failed to load shipment inspections: " + err.message, "error");
        }
      }
    );
}

async function processShipmentInspection(shipmentId, decision) {
  try {
    const reasonEl = document.getElementById(`inspection-reason-${shipmentId}`);
    const reason = reasonEl ? reasonEl.value.trim() : "";

    if (decision === "rejected" && !reason) {
      showToast("Please enter a reason before rejecting the inspection.", "error");
      if (reasonEl) reasonEl.focus();
      return;
    }

    const ref = db.collection("shipments").doc(shipmentId);
    const snap = await ref.get();
    const data = snap.data() || {};

    const updatePayload = {
      approvalStatus: decision,
      status: decision === "approved" ? "approved" : "rejected",
      reviewedAt: firebase.firestore.FieldValue.serverTimestamp(),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    };
    
    if (decision === "rejected") {
      updatePayload.rejectionReason = reason;
    } else if (reason) {
      updatePayload.approvalNote = reason;
    }

    await ref.update(updatePayload);

    if (data.sellerId) {
      const code = data.transitCode || shipmentId;
      const content =
        decision === "rejected"
          ? `Inspection for ${code} was rejected. Reason: ${reason}`
          : reason
            ? `Inspection for ${code} was approved. Note: ${reason}`
            : `Inspection for ${code} was approved.`;

      await db.collection("messages").add({
        senderId: auth.currentUser ? auth.currentUser.uid : "admin",
        recipientId: data.sellerId,
        shipmentId,
        transitCode: data.transitCode || null,
        type: `shipment_inspection_${decision}`,
        content,
        status: "unread",
        timestamp: firebase.firestore.FieldValue.serverTimestamp(),
      });
    }

    if (reasonEl) reasonEl.value = "";
    logActivity("Shipment Inspection", `${shipmentId} -> ${decision}`);
    showToast(`Inspection ${decision}`, "success");
  } catch (err) {
    console.error("processShipmentInspection error:", err);
    showToast("Could not update inspection: " + err.message, "error");
  }
}

async function processApproval(id, decision, sellerId = "") {
  try {
    const msgInput = document.getElementById(`approval-msg-${id}`);
    const note = msgInput ? msgInput.value.trim() : "";

    if (decision === "rejected" && !note) {
      showToast("Please enter a reason before rejecting.", "error");
      if (msgInput) msgInput.focus();
      return;
    }

    let updateData = {
      status: decision,
      approvedAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    let tCode = null;
    if (decision === "approved") {
      tCode = generateTransitCode();
      updateData.transitCode = tCode;
      if (note) updateData.approvalNote = note;
      showToast(`Item is now live! Code: ${tCode}`, "success");
    } else {
      updateData.rejectionReason = note;
      showToast("Item rejected", "success");
    }

    await db.collection("products").doc(id).update(updateData);

    if (sellerId) {
      const baseText = decision === "approved"
        ? `Your product was approved. Transit Code: ${tCode}`
        : "Your product was rejected.";
      const content = note ? `${baseText} - ${note}` : baseText;

      await db.collection("messages").add({
        senderId: "admin",
        recipientId: sellerId,
        content,
        timestamp: firebase.firestore.FieldValue.serverTimestamp(),
        status: "unread",
        type: decision === "approved" ? "product_approved" : "product_rejected"
      });
    }

    if (msgInput) msgInput.value = "";
    logActivity("Product Approval", `Status: ${decision} | ID: ${id}`);
  } catch (error) {
    console.error("Approval Error:", error);
    showToast("Error updating product: " + error.message, "error");
  }
}

let allClientsCache = [];

function loadTransactionsRealtime() {
  console.log("Transactions module: Ready and waiting for code.");
}

function updateOverviewStats() {
  console.log("Overview Stats: Ready and waiting for code.");
}

// The Slideshow Logic

let adminCurrentSlide = 0;
let adminSlides = [];

function openAdminSlideshow(images) {
  if (!images || images.length === 0) return;
  adminSlides = images;
  adminCurrentSlide = 0;

  let modal = document.getElementById("admin-slideshow-modal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "admin-slideshow-modal";
    // z-[999] ensures it stays above the sidebar and header
    modal.className = "fixed inset-0 bg-black/98 z-[999] hidden flex items-center justify-center p-4 backdrop-blur-xl";
    document.body.appendChild(modal);
  }

  modal.classList.remove("hidden");
  modal.style.display = "flex"; // Ensure flex display is active
  document.body.style.overflow = "hidden"; // Stop background from scrolling
  renderAdminSlide();
}

function renderAdminSlide() {
  const modal = document.getElementById("admin-slideshow-modal");
  modal.innerHTML = `
    <button onclick="closeAdminSlideshow()" class="absolute top-6 right-6 text-zinc-500 hover:text-white text-5xl z-[1000] transition-colors cursor-pointer p-4">
      &times;
    </button>

    <div class="relative w-full max-w-5xl h-[85vh] flex items-center justify-center">
      <img src="${adminSlides[adminCurrentSlide]}" class="max-w-full max-h-full object-contain rounded-lg shadow-2xl border border-zinc-800">

      ${adminSlides.length > 1 ? `
        <button onclick="changeAdminSlide(-1)" class="absolute left-4 bg-white/5 hover:bg-white/10 w-14 h-14 rounded-full flex items-center justify-center text-white transition-all cursor-pointer">❮</button>
        <button onclick="changeAdminSlide(1)" class="absolute right-4 bg-white/5 hover:bg-white/10 w-14 h-14 rounded-full flex items-center justify-center text-white transition-all cursor-pointer">❯</button>

        <div class="absolute -bottom-10 left-1/2 -translate-x-1/2 text-zinc-500 font-mono text-sm">
          ${adminCurrentSlide + 1} / ${adminSlides.length}
        </div>
      ` : ""}
    </div>
  `;
}

function changeAdminSlide(dir) {
  adminCurrentSlide = (adminCurrentSlide + dir + adminSlides.length) % adminSlides.length;
  renderAdminSlide();
}

// THE FIX: Explicitly hide and reset display
function closeAdminSlideshow() {
  const modal = document.getElementById("admin-slideshow-modal");
  if (modal) {
    modal.classList.add("hidden");
    modal.style.display = "none";
    document.body.style.overflow = "auto"; // Re-enable scrolling
  }
}

// Optional: Exit on Escape key
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeAdminSlideshow();
});

// --- Client Search & Messaging Logic ---

async function searchClients() {
  const searchTypeEl = document.getElementById("search-type");
  const searchType = searchTypeEl ? searchTypeEl.value : "email";
  const query = document.getElementById("client-search-input").value.trim().toLowerCase();

  if (!query) {
    renderClientsList(allClientsCache);
    return;
  }

  const filtered = allClientsCache.filter((c) => {
    if (searchType === "phone") {
      return (c.phone || "").toLowerCase().includes(query);
    }
    return (c.email || "").includes(query);
  });

  if (filtered.length > 0) {
    renderClientsList(filtered);
    return;
  }

  // Fallback to searching sellers in products if not in users collection
  const listContainer = document.getElementById("clients-list");
  listContainer.innerHTML = `
    <div class="flex flex-col items-center justify-center p-12 space-y-4">
      <div class="w-8 h-8 border-4 border-red-600 border-t-transparent rounded-full animate-spin"></div>
      <p class="text-zinc-500 animate-pulse font-medium">Searching sellers...</p>
    </div>`;

  try {
    const snapshot = await db
      .collection("products")
      .where("sellerEmail", "==", query)
      .get();

    if (snapshot.empty) {
      renderClientsList([]);
      return;
    }

    const seen = new Map();
    snapshot.forEach((doc) => {
      const d = doc.data();
      if (d.sellerId && !seen.has(d.sellerId)) {
        seen.set(d.sellerId, {
          id: d.sellerId,
          name: d.sellerName || "Unknown Seller",
          email: (d.sellerEmail || "").toLowerCase(),
          rawEmail: d.sellerEmail || "",
          phone: ""
        });
      }
    });

    renderClientsList(Array.from(seen.values()));
    logActivity("Search", `Searched for client: ${query}`);
  } catch (error) {
    console.error("Search Error:", error);
    showToast("Search failed: " + error.message, "error");
  }
}

// --- Messaging System Functions ---

function prepareAdminMessage(userId, userEmail) {
  // 1. Move the UI to the Messages tab
  switchTab("messages");

  // 2. Build the message interface inside the messages container
  const container = document.getElementById("messages");
  container.innerHTML = `
    <div class="max-w-2xl animate-fadeIn">
      <div class="flex items-center gap-4 mb-8">
        <button onclick="switchTab('clients')" class="text-zinc-500 hover:text-white transition-colors">← Back</button>
        <h2 class="text-3xl font-bold">Message Seller</h2>
      </div>

      <div class="bg-zinc-900 p-8 rounded-[32px] border border-zinc-800 shadow-2xl">
        <p class="text-zinc-500 text-xs font-bold uppercase tracking-widest mb-2">Recipient</p>
        <p class="text-white font-mono mb-6">${escapeHtml(userEmail)}</p>

        <label class="block text-zinc-500 text-xs font-bold uppercase tracking-widest mb-2">Message Body</label>
        <textarea id="admin-msg-content"
                  class="w-full bg-zinc-800 border-none rounded-2xl p-4 text-white placeholder-zinc-600 focus:ring-2 focus:ring-red-600 min-h-[200px] outline-none transition-all"
                  placeholder="Type instructions or feedback for the seller..."></textarea>

        <button type="button"
                data-recipient-id="${escapeHtml(userId)}"
                onclick="sendAdminMessageToUser(this.dataset.recipientId)"
                class="w-full mt-6 bg-white text-black font-black py-4 rounded-xl hover:bg-red-600 hover:text-white transition-all">
          SEND NOTIFICATION
        </button>
      </div>
    </div>
  `;
}

async function sendAdminMessageToUser(recipientId) {
  const text = document.getElementById("admin-msg-content").value.trim();

  if (!text) return showToast("Please type a message", "error");

  try {
    await db.collection("messages").add({
      senderId: "admin",
      recipientId: recipientId,
      content: text,
      timestamp: firebase.firestore.FieldValue.serverTimestamp(),
      status: "unread",
      type: "admin_alert"
    });

    showToast("Message sent to seller!", "success");
    logActivity("Sent Message", `To User: ${recipientId}`);

    // Reset the message tab view
    document.getElementById("messages").innerHTML = `
      <h2 class="text-3xl font-bold mb-6">Messages</h2>
      <div class="p-10 bg-zinc-900/50 border border-dashed border-zinc-800 rounded-3xl text-center">
        <p class="text-zinc-500">Your message has been delivered successfully.</p>
      </div>`;
  } catch (e) {
    showToast("Failed to send", "error");
  }
}
