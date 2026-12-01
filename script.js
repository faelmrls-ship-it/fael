
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";

import {
  getFirestore,
  collection,
  addDoc,
  doc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

import {
  getAuth,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";

import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-storage.js";

/* =====================================
   FIREBASE CONFIGURATION
===================================== */

const firebaseConfig = {
  apiKey: "AIzaSyDMt3c77YhvazEqhTSu__M-uQ5E77luzXk",
  authDomain: "e-borrow-1ee82.firebaseapp.com",
  projectId: "e-borrow-1ee82",
  storageBucket: "e-borrow-1ee82.firebasestorage.app",
  messagingSenderId: "80219432128",
  appId: "1:80219432128:web:2ddd6fcc146d1ec7883925"
};

const ADMIN_EMAIL = "fael.mrls@gmail.com";

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
const storage = getStorage(app);

/* =====================================
   GLOBAL VARIABLES
===================================== */

let currentUser = null;
let isAdmin = false;
let equipmentList = [];
let borrowingList = [];
let editingId = null;
let selectedImageFile = null;

let unsubscribeEquipment = null;
let unsubscribeBorrowings = null;

/* =====================================
   HELPERS
===================================== */

const getElement = id => document.getElementById(id);

function showToast(message) {
  const toast = getElement("toast");

  if (!toast) {
    alert(message);
    return;
  }

  toast.textContent = message;
  toast.classList.add("show");

  setTimeout(() => toast.classList.remove("show"), 3000);
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function formatDate(value) {
  if (!value) return "—";

  const date = value?.toDate
    ? value.toDate()
    : new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
}

function getAvailable(item) {
  return Number(item.availableQuantity ?? item.quantity ?? 0);
}

function getStatus(item) {
  if (
    item.condition === "Damaged" ||
    item.condition === "Needs Repair"
  ) return "Unavailable";

  if (getAvailable(item) <= 0) return "Borrowed";

  return "Available";
}

function isActive(record) {
  return record.status === "Borrowed";
}

/* =====================================
   AUTHENTICATION
===================================== */

onAuthStateChanged(auth, async user => {
  currentUser = user;

  if (!user) {
    isAdmin = false;
    stopListeners();
    updateAccountDisplay();
    updateAdminControls();

    try {
      await signInAnonymously(auth);
    } catch (error) {
      console.error("Anonymous authentication:", error);
      showToast("Hindi makakonekta sa Firebase Authentication.");
    }

    return;
  }

  isAdmin =
    user.isAnonymous === false &&
    user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  updateAccountDisplay();
  updateAdminControls();
  startListeners();
});

function stopListeners() {
  if (unsubscribeEquipment) {
    unsubscribeEquipment();
    unsubscribeEquipment = null;
  }

  if (unsubscribeBorrowings) {
    unsubscribeBorrowings();
    unsubscribeBorrowings = null;
  }
}

function startListeners() {
  if (!unsubscribeEquipment) listenToEquipment();

  // Borrowing records are private: admin only.
  if (isAdmin && !unsubscribeBorrowings) {
    listenToBorrowings();
  }

  if (!isAdmin && unsubscribeBorrowings) {
    unsubscribeBorrowings();
    unsubscribeBorrowings = null;
    borrowingList = [];
    renderBorrowings();
    renderHistory();
    renderNotifications();
    renderDashboard();
  }
}

function updateAccountDisplay() {
  const email = getElement("userEmail");
  const role = getElement("userRole");

  if (email) {
    email.textContent = isAdmin ? ADMIN_EMAIL : "Guest Borrower";
  }

  if (role) {
    role.textContent = isAdmin ? "Administrator" : "Borrower Access";
  }

  getElement("adminLoginButton")?.classList.toggle("hidden", isAdmin);
  getElement("adminLogoutButton")?.classList.toggle("hidden", !isAdmin);
}

function updateAdminControls() {
  document.querySelectorAll(".admin-only").forEach(element => {
    element.classList.toggle("hidden", !isAdmin);
  });

  getElement("addEquipmentButton")?.classList.toggle("hidden", !isAdmin);
}

getElement("adminLoginButton")?.addEventListener("click", () => {
  if (isAdmin) return;
  getElement("adminDialog")?.showModal();
});

getElement("adminLogoutButton")?.addEventListener("click", async () => {
  if (!isAdmin) return;

  try {
    await signOut(auth);
    showToast("Admin logged out.");
  } catch (error) {
    console.error(error);
    showToast("Hindi matagumpay ang logout.");
  }
});

getElement("adminForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  const email = getElement("adminEmail")?.value.trim();
  const password = getElement("adminPassword")?.value;

  if (!email || !password) {
    showToast("Ilagay ang admin email at password.");
    return;
  }

  if (email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
    showToast("Hindi authorized ang email na ito.");
    return;
  }

  try {
    await signInWithEmailAndPassword(auth, email, password);

    getElement("adminDialog")?.close();
    getElement("adminForm")?.reset();

    showToast("Admin login successful!");
  } catch (error) {
    console.error(error);
    showToast("Mali ang email o password.");
  }
});

/* =====================================
   MODAL CLOSE BUTTONS
===================================== */

document.addEventListener("click", event => {
  const closeButton = event.target.closest("[data-close]");
  if (!closeButton) return;

  const dialog = getElement(closeButton.dataset.close);
  if (dialog?.open) dialog.close();
});

/* =====================================
   FIRESTORE LISTENERS
===================================== */

function listenToEquipment() {
  unsubscribeEquipment = onSnapshot(
    collection(db, "equipment"),
    snapshot => {
      equipmentList = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
      }));

      equipmentList.sort((a, b) => {
        const dateA = a.createdAt?.toMillis?.() || 0;
        const dateB = b.createdAt?.toMillis?.() || 0;
        return dateB - dateA;
      });

      renderEquipment();
      renderDashboard();
      renderBorrowEquipmentOptions();
    },
    error => {
      console.error("Equipment listener:", error);
      showToast("Hindi ma-load ang inventory. Suriin ang Firestore Rules.");
    }
  );
}

function listenToBorrowings() {
  unsubscribeBorrowings = onSnapshot(
    collection(db, "borrowings"),
    snapshot => {
      borrowingList = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
      }));

      borrowingList.sort((a, b) => {
        const dateA = a.createdAt?.toMillis?.() || 0;
        const dateB = b.createdAt?.toMillis?.() || 0;
        return dateB - dateA;
      });

      renderBorrowings();
      renderHistory();
      renderDashboard();
      renderNotifications();
    },
    error => {
      console.error("Borrowings listener:", error);
      showToast("Hindi ma-load ang borrowing records.");
    }
  );
}

/* =====================================
   INVENTORY
===================================== */

function renderEquipment() {
  const container = getElement("inventoryContainer");
  if (!container) return;

  const search = (getElement("searchInput")?.value || "").toLowerCase();
  const category = getElement("filterCategory")?.value || "";
  const status = getElement("filterStatus")?.value || "";

  const filtered = equipmentList.filter(item => {
    const matchesSearch =
      (item.name || "").toLowerCase().includes(search) ||
      (item.category || "").toLowerCase().includes(search);

    return matchesSearch &&
      (!category || item.category === category) &&
      (!status || getStatus(item) === status);
  });

  if (!filtered.length) {
    container.innerHTML = `
      <div class="empty-state">
        <strong>Walang equipment na nakita.</strong>
        Subukang baguhin ang search o filter.
      </div>`;
    return;
  }

  container.innerHTML = filtered.map(item => `
    <article class="equipment-card">
      <img
        class="equipment-image"
        src="${escapeHTML(item.image || "https://placehold.co/600x400?text=Equipment")}"
        alt="${escapeHTML(item.name)}"
      >

      <div class="equipment-info">
        <h3>${escapeHTML(item.name)}</h3>
        <p>Category: ${escapeHTML(item.category || "Other")}</p>
        <p>Condition: ${escapeHTML(item.condition || "Good")}</p>
        <p>Available: ${getAvailable(item)} / ${Number(item.quantity || 0)}</p>

        <span class="status-badge ${
          getStatus(item) === "Borrowed" ? "borrowed" :
          getStatus(item) === "Unavailable" ? "unavailable" : ""
        }">${getStatus(item)}</span>

        ${isAdmin ? `
          <div style="display:flex;gap:8px;margin-top:14px;">
            <button class="secondary-button" data-edit="${item.id}">Edit</button>
            <button class="danger-button" data-delete="${item.id}">Delete</button>
          </div>
        ` : ""}
      </div>
    </article>
  `).join("");
}

getElement("searchInput")?.addEventListener("input", renderEquipment);
getElement("filterCategory")?.addEventListener("change", renderEquipment);
getElement("filterStatus")?.addEventListener("change", renderEquipment);

/* =====================================
   DASHBOARD
===================================== */

function renderDashboard() {
  const totalItems = equipmentList.length;

  const totalQuantity = equipmentList.reduce(
    (sum, item) => sum + Number(item.quantity || 0), 0
  );

  const availableItems = equipmentList.reduce(
    (sum, item) => sum + getAvailable(item), 0
  );

  const borrowedItems = borrowingList
    .filter(isActive)
    .reduce((sum, item) => sum + Number(item.quantity || 0), 0);

  if (getElement("totalItems")) getElement("totalItems").textContent = totalItems;
  if (getElement("totalQuantity")) getElement("totalQuantity").textContent = totalQuantity;
  if (getElement("availableItems")) getElement("availableItems").textContent = availableItems;
  if (getElement("borrowedItems")) getElement("borrowedItems").textContent = borrowedItems;

  const recent = getElement("recentEquipment");

  if (recent) {
    recent.innerHTML = equipmentList.length
      ? equipmentList.slice(0, 5).map(item => `
          <div class="notification-item">
            <div>
              <p><strong>${escapeHTML(item.name)}</strong></p>
              <small>${escapeHTML(item.category || "Other")} · Available: ${getAvailable(item)}</small>
            </div>
          </div>
        `).join("")
      : `<div class="empty-state">Wala pang equipment.</div>`;
  }

  const active = borrowingList.filter(isActive);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const overdue = active.filter(record => {
    if (!record.dueDate) return false;
    return new Date(record.dueDate + "T00:00:00") < today;
  }).length;

  const dueToday = active.filter(record => {
    if (!record.dueDate) return false;
    return new Date(record.dueDate + "T00:00:00").getTime() === today.getTime();
  }).length;

  if (getElement("overdueCount")) getElement("overdueCount").textContent = overdue;
  if (getElement("dueTodayCount")) getElement("dueTodayCount").textContent = dueToday;
}

/* =====================================
   BORROW EQUIPMENT DROPDOWN
===================================== */

function renderBorrowEquipmentOptions() {
  const select = getElement("borrowEquipment");
  if (!select) return;

  const previousValue = select.value;

  select.innerHTML = `
    <option value="">Select equipment</option>
    ${equipmentList
      .filter(item => getAvailable(item) > 0 && getStatus(item) !== "Unavailable")
      .map(item => `
        <option value="${item.id}">
          ${escapeHTML(item.name)} — ${getAvailable(item)} available
        </option>
      `).join("")}
  `;

  if (equipmentList.some(item => item.id === previousValue)) {
    select.value = previousValue;
  }
}

/* =====================================
   BORROW REQUEST - PENDING
===================================== */

getElement("borrowForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser) {
    showToast("Sandali, kumokonekta pa ang system.");
    return;
  }

  const borrowerName = getElement("borrowerName")?.value.trim();
  const borrowerId = getElement("borrowerId")?.value.trim();
  const borrowerContact = getElement("borrowerContact")?.value.trim() || "";
  const equipmentId = getElement("borrowEquipment")?.value;
  const quantity = Number(getElement("borrowQuantity")?.value);
  const dueDate = getElement("dueDate")?.value;

  if (
    !borrowerName || !borrowerId || !equipmentId ||
    !Number.isInteger(quantity) || quantity < 1 || !dueDate
  ) {
    showToast("Pakikumpleto ang borrow form.");
    return;
  }

  const item = equipmentList.find(equipment => equipment.id === equipmentId);

  if (!item) {
    showToast("Hindi makita ang napiling equipment.");
    return;
  }

  if (getStatus(item) === "Unavailable" || quantity > getAvailable(item)) {
    showToast("Hindi sapat ang available equipment.");
    return;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (new Date(dueDate + "T00:00:00") < today) {
    showToast("Hindi maaaring lumipas na ang due date.");
    return;
  }

  try {
    await addDoc(collection(db, "borrowings"), {
      borrowerName,
      borrowerId,
      borrowerContact,
      equipmentId,
      equipmentName: item.name,
      quantity,
      borrowDate: new Date().toISOString().slice(0, 10),
      dueDate,
      status: "Pending"
    });

    getElement("borrowForm").reset();
    showToast("Naipadala ang request! Hintayin ang approval ng admin.");
  } catch (error) {
    console.error("Borrow request error:", error);
    showToast("Hindi naipadala ang request. Suriin ang Firebase Rules.");
  }
});

/* =====================================
   BORROWING TABLE - ADMIN
===================================== */

function renderBorrowings() {
  const tbody = getElement("activeBorrowingsBody");
  if (!tbody) return;

  if (!isAdmin) {
    tbody.innerHTML = `
      <tr><td colspan="7">Admin lamang ang maaaring tumingin sa borrowing records.</td></tr>`;
    return;
  }

  if (!borrowingList.length) {
    tbody.innerHTML = `
      <tr><td colspan="7" class="empty-state">Walang borrowing requests.</td></tr>`;
    return;
  }

  tbody.innerHTML = borrowingList
    .filter(record => record.status === "Pending" || record.status === "Borrowed")
    .map(record => `
      <tr>
        <td>${escapeHTML(record.borrowerName)}</td>
        <td>${escapeHTML(record.equipmentName)}</td>
        <td>${Number(record.quantity || 0)}</td>
        <td>${formatDate(record.dueDate)}</td>
        <td>
          <span class="status-badge ${record.status === "Pending" ? "" : "borrowed"}">
            ${escapeHTML(record.status)}
          </span>
        </td>
        <td>
          ${record.status === "Pending"
            ? `<button class="primary-button" data-approve="${record.id}">Approve</button>
               <button class="danger-button" data-reject="${record.id}">Reject</button>`
            : `<button class="secondary-button" data-return="${record.id}">Return</button>`
          }
        </td>
      </tr>
    `).join("");
}

/* =====================================
   APPROVE BORROW REQUEST
===================================== */

async function approveBorrowing(borrowingId) {
  if (!isAdmin) {
    showToast("Admin lamang ang maaaring mag-approve.");
    return;
  }

  try {
    const borrowingRef = doc(db, "borrowings", borrowingId);

    await runTransaction(db, async transaction => {
      const borrowingSnapshot = await transaction.get(borrowingRef);

      if (!borrowingSnapshot.exists()) {
        throw new Error("Hindi makita ang borrowing request.");
      }

      const record = borrowingSnapshot.data();

      if (record.status !== "Pending") {
        throw new Error("Hindi na Pending ang request na ito.");
      }

      const equipmentRef = doc(db, "equipment", record.equipmentId);
      const equipmentSnapshot = await transaction.get(equipmentRef);

      if (!equipmentSnapshot.exists()) {
        throw new Error("Hindi makita ang equipment.");
      }

      const item = equipmentSnapshot.data();
      const available = Number(item.availableQuantity ?? item.quantity ?? 0);

      if (available < Number(record.quantity)) {
        throw new Error("Hindi sapat ang available quantity.");
      }

      if (item.condition === "Damaged" || item.condition === "Needs Repair") {
        throw new Error("Hindi maaaring hiramin ang equipment na ito.");
      }

      transaction.update(equipmentRef, {
        availableQuantity: available - Number(record.quantity)
      });

      transaction.update(borrowingRef, {
        status: "Borrowed",
        approvedAt: serverTimestamp()
      });
    });

    showToast("Na-approve ang borrowing request.");
  } catch (error) {
    console.error(error);
    showToast(error.message || "Hindi ma-approve ang request.");
  }
}

/* =====================================
   REJECT BORROW REQUEST
===================================== */

async function rejectBorrowing(borrowingId) {
  if (!isAdmin) return;

  try {
    const record = borrowingList.find(item => item.id === borrowingId);

    if (!record || record.status !== "Pending") {
      throw new Error("Hindi makita ang pending request.");
    }

    await deleteDoc(doc(db, "borrowings", borrowingId));
    showToast("Na-reject ang borrow request.");
  } catch (error) {
    console.error(error);
    showToast(error.message || "Hindi ma-reject ang request.");
  }
}

/* =====================================
   RETURN EQUIPMENT - ADMIN ONLY
===================================== */

async function returnEquipment(borrowingId) {
  if (!isAdmin) {
    showToast("Admin lamang ang maaaring mag-record ng return.");
    return;
  }

  try {
    const borrowingRef = doc(db, "borrowings", borrowingId);

    await runTransaction(db, async transaction => {
      const borrowingSnapshot = await transaction.get(borrowingRef);

      if (!borrowingSnapshot.exists()) {
        throw new Error("Hindi makita ang borrowing record.");
      }

      const record = borrowingSnapshot.data();

      if (record.status !== "Borrowed") {
        throw new Error("Hindi active ang borrowing na ito.");
      }

      const equipmentRef = doc(db, "equipment", record.equipmentId);
      const equipmentSnapshot = await transaction.get(equipmentRef);

      if (!equipmentSnapshot.exists()) {
        throw new Error("Hindi makita ang equipment.");
      }

      const item = equipmentSnapshot.data();
      const available = Number(item.availableQuantity ?? 0);

      transaction.update(equipmentRef, {
        availableQuantity: available + Number(record.quantity || 0)
      });

      transaction.update(borrowingRef, {
        status: "Returned",
        returnedAt: serverTimestamp()
      });
    });

    showToast("Matagumpay na naibalik ang equipment.");
  } catch (error) {
    console.error(error);
    showToast(error.message || "Hindi matagumpay ang return.");
  }
}

/* =====================================
   HISTORY
===================================== */

function renderHistory() {
  const tbody = getElement("historyBody");
  if (!tbody) return;

  if (!isAdmin) {
    tbody.innerHTML = `
      <tr><td colspan="7">Admin lamang ang maaaring tumingin sa history.</td></tr>`;
    return;
  }

  if (!borrowingList.length) {
    tbody.innerHTML = `
      <tr><td colspan="7" class="empty-state">Wala pang history.</td></tr>`;
    return;
  }

  tbody.innerHTML = borrowingList.map(record => `
    <tr>
      <td>${escapeHTML(record.borrowerName)}</td>
      <td>${escapeHTML(record.equipmentName)}</td>
      <td>${Number(record.quantity || 0)}</td>
      <td>${formatDate(record.borrowDate)}</td>
      <td>${formatDate(record.dueDate)}</td>
      <td>${formatDate(record.returnedAt)}</td>
      <td>
        <span class="status-badge ${record.status === "Borrowed" ? "borrowed" : ""}">
          ${escapeHTML(record.status)}
        </span>
      </td>
    </tr>
  `).join("");
}

getElement("exportHistory")?.addEventListener("click", () => {
  if (!isAdmin) {
    showToast("Admin lamang ang maaaring mag-export ng history.");
    return;
  }

  if (!borrowingList.length) {
    showToast("Walang history na ie-export.");
    return;
  }

  const rows = [
    ["Borrower", "Borrower ID", "Equipment", "Quantity", "Borrow Date", "Due Date", "Return Date", "Status"],
    ...borrowingList.map(record => [
      record.borrowerName,
      record.borrowerId,
      record.equipmentName,
      record.quantity,
      record.borrowDate,
      record.dueDate,
      formatDate(record.returnedAt),
      record.status
    ])
  ];

  const csv = rows.map(row =>
    row.map(value => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")
  ).join("\n");

  const blob = new Blob(["\uFEFF" + csv], {
    type: "text/csv;charset=utf-8;"
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = "E-BORROW-History.csv";
  link.click();

  URL.revokeObjectURL(url);
});

/* =====================================
   NOTIFICATIONS
===================================== */

function renderNotifications() {
  const container = getElement("notificationsContainer");
  if (!container) return;

  if (!isAdmin) {
    container.innerHTML = `<div class="empty-state">Admin lamang ang maaaring tumingin sa borrowing alerts.</div>`;
    return;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const notices = borrowingList
    .filter(isActive)
    .map(record => {
      if (!record.dueDate) return null;

      const due = new Date(record.dueDate + "T00:00:00");

      if (due < today) {
        return {
          title: "Overdue equipment",
          message: `${record.equipmentName} — ${record.borrowerName}`
        };
      }

      if (due.getTime() === today.getTime()) {
        return {
          title: "Due today",
          message: `${record.equipmentName} — ${record.borrowerName}`
        };
      }

      return null;
    })
    .filter(Boolean);

  container.innerHTML = notices.length
    ? notices.map(notice => `
        <div class="notification-item">
          <div>
            <p><strong>${escapeHTML(notice.title)}</strong></p>
            <small>${escapeHTML(notice.message)}</small>
          </div>
        </div>
      `).join("")
    : `<div class="empty-state">Walang bagong notifications.</div>`;

  const badge = getElement("notificationBadge");

  if (badge) {
    badge.textContent = notices.length;
    badge.classList.toggle("hidden", notices.length === 0);
  }
}

/* =====================================
   IMAGE COMPRESSION
===================================== */

function compressImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Image file lamang ang puwedeng i-upload."));
      return;
    }

    const image = new Image();
    const objectURL = URL.createObjectURL(file);

    image.onload = () => {
      const maxWidth = 1000;
      const scale = Math.min(1, maxWidth / image.width);

      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);

      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      canvas.toBlob(blob => {
        URL.revokeObjectURL(objectURL);

        if (!blob) {
          reject(new Error("Hindi ma-compress ang image."));
          return;
        }

        resolve(blob);
      }, "image/jpeg", 0.75);
    };

    image.onerror = () => {
      URL.revokeObjectURL(objectURL);
      reject(new Error("Hindi mabasa ang image."));
    };

    image.src = objectURL;
  });
}

getElement("equipmentImage")?.addEventListener("change", event => {
  const file = event.target.files?.[0];
  if (!file) return;

  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

  if (!allowedTypes.includes(file.type)) {
    showToast("JPG, PNG, o WEBP images lamang.");
    event.target.value = "";
    return;
  }

  if (file.size > 5 * 1024 * 1024) {
    showToast("Maximum image size bago i-compress ay 5MB.");
    event.target.value = "";
    return;
  }

  selectedImageFile = file;

  const preview = getElement("imagePreview");

  if (preview) {
    preview.src = URL.createObjectURL(file);
    preview.classList.remove("hidden");
  }
});

async function uploadEquipmentImage(file, equipmentId) {
  const compressed = await compressImage(file);
  const imageRef = ref(storage, `equipment/${equipmentId}.jpg`);

  await uploadBytes(imageRef, compressed, {
    contentType: "image/jpeg"
  });

  return getDownloadURL(imageRef);
}

/* =====================================
   ADD / EDIT EQUIPMENT
===================================== */

function openEquipmentModal(item = null) {
  if (!isAdmin) {
    showToast("Admin lamang ang maaaring mag-manage ng equipment.");
    return;
  }

  editingId = item?.id || null;
  selectedImageFile = null;

  getElement("equipmentForm")?.reset();

  if (getElement("equipmentModalTitle")) {
    getElement("equipmentModalTitle").textContent =
      item ? "Edit Equipment" : "Add Equipment";
  }

  if (item) {
    getElement("equipmentName").value = item.name || "";
    getElement("equipmentCategory").value = item.category || "";
    getElement("equipmentQuantity").value = item.quantity || 1;
    getElement("equipmentCondition").value = item.condition || "Good";
    getElement("equipmentDescription").value = item.description || "";

    const preview = getElement("imagePreview");

    if (preview) {
      preview.src = item.image || "";
      preview.classList.toggle("hidden", !item.image);
    }
  } else {
    const preview = getElement("imagePreview");

    if (preview) {
      preview.src = "";
      preview.classList.add("hidden");
    }
  }

  getElement("equipmentDialog")?.showModal();
}

getElement("addEquipmentButton")?.addEventListener("click", () => {
  openEquipmentModal();
});

getElement("quickAdd")?.addEventListener("click", () => {
  openEquipmentModal();
});

getElement("equipmentForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  if (!isAdmin) {
    showToast("Admin lamang ang maaaring magdagdag ng equipment.");
    return;
  }

  const name = getElement("equipmentName")?.value.trim();
  const category = getElement("equipmentCategory")?.value;
  const quantity = Number(getElement("equipmentQuantity")?.value);
  const condition = getElement("equipmentCondition")?.value;
  const description = getElement("equipmentDescription")?.value.trim();

  if (!name || !category || !Number.isInteger(quantity) || quantity < 1 || !condition) {
    showToast("Pakikumpleto nang tama ang equipment form.");
    return;
  }

  try {
    if (editingId) {
      const oldItem = equipmentList.find(item => item.id === editingId);

      if (!oldItem) throw new Error("Hindi makita ang equipment.");

      const borrowedQuantity =
        Number(oldItem.quantity || 0) -
        Number(oldItem.availableQuantity ?? oldItem.quantity ?? 0);

      if (quantity < borrowedQuantity) {
        throw new Error("Hindi maaaring mas mababa ang total quantity kaysa sa kasalukuyang hiniram.");
      }

      let image = oldItem.image || "";

      if (selectedImageFile) {
        image = await uploadEquipmentImage(selectedImageFile, editingId);
      }

      await updateDoc(doc(db, "equipment", editingId), {
        name,
        category,
        quantity,
        availableQuantity: quantity - borrowedQuantity,
        condition,
        description,
        image,
        updatedAt: serverTimestamp()
      });

      showToast("Na-update ang equipment.");
    } else {
      const newEquipment = await addDoc(collection(db, "equipment"), {
        name,
        category,
        quantity,
        availableQuantity: quantity,
        condition,
        description,
        image: "",
        createdAt: serverTimestamp()
      });

      if (selectedImageFile) {
        const image = await uploadEquipmentImage(selectedImageFile, newEquipment.id);
        await updateDoc(newEquipment, { image });
      }

      showToast("Nadagdag ang bagong equipment.");
    }

    getElement("equipmentForm").reset();
    getElement("equipmentDialog")?.close();

    selectedImageFile = null;
    editingId = null;
  } catch (error) {
    console.error(error);
    showToast(error.message || "Hindi na-save ang equipment.");
  }
});

/* =====================================
   EDIT / DELETE / APPROVE / RETURN
===================================== */

document.addEventListener("click", async event => {
  const editButton = event.target.closest("[data-edit]");
  const deleteButton = event.target.closest("[data-delete]");
  const approveButton = event.target.closest("[data-approve]");
  const rejectButton = event.target.closest("[data-reject]");
  const returnButton = event.target.closest("[data-return]");

  if (editButton) {
    if (!isAdmin) return showToast("Admin lamang ang maaaring mag-edit.");

    const item = equipmentList.find(
      equipment => equipment.id === editButton.dataset.edit
    );

    if (item) openEquipmentModal(item);
  }

  if (deleteButton) {
    if (!isAdmin) return showToast("Admin lamang ang maaaring mag-delete.");

    const id = deleteButton.dataset.delete;
    const item = equipmentList.find(equipment => equipment.id === id);

    if (!item) return;

    const hasActiveBorrowing = borrowingList.some(record =>
      record.equipmentId === id &&
      (record.status === "Borrowed" || record.status === "Pending")
    );

    if (hasActiveBorrowing) {
      showToast("Hindi maaaring i-delete habang may pending o active borrowing.");
      return;
    }

    if (!confirm(`Sigurado ka bang i-delete ang ${item.name}?`)) return;

    try {
      await deleteDoc(doc(db, "equipment", id));

      if (item.image) {
        try {
          await deleteObject(ref(storage, `equipment/${id}.jpg`));
        } catch (error) {
          console.warn("Image deletion skipped:", error);
        }
      }

      showToast("Na-delete ang equipment.");
    } catch (error) {
      console.error(error);
      showToast("Hindi ma-delete ang equipment.");
    }
  }

  if (approveButton) {
    if (confirm("Sigurado ka bang i-approve ang request na ito?")) {
      await approveBorrowing(approveButton.dataset.approve);
    }
  }

  if (rejectButton) {
    if (confirm("Sigurado ka bang i-reject ang request na ito?")) {
      await rejectBorrowing(rejectButton.dataset.reject);
    }
  }

  if (returnButton) {
    if (confirm("Sigurado ka bang ibabalik ang equipment na ito?")) {
      await returnEquipment(returnButton.dataset.return);
    }
  }
});

/* =====================================
   NAVIGATION
===================================== */

function showPage(view) {
  const target = getElement(view + "View");
  if (!target) return;

  document.querySelectorAll(".page-view").forEach(page => {
    page.classList.add("hidden");
  });

  target.classList.remove("hidden");

  document.querySelectorAll(".nav-link[data-view]").forEach(link => {
    link.classList.toggle("active", link.dataset.view === view);
  });

  const titles = {
    dashboard: "Dashboard",
    inventory: "Inventory",
    borrow: "Borrow / Return",
    history: "History",
    notifications: "Notifications"
  };

  if (getElement("pageTitle")) {
    getElement("pageTitle").textContent = titles[view] || "E-BORROW";
  }
}

document.querySelectorAll(".nav-link[data-view]").forEach(link => {
  link.addEventListener("click", () => {
    showPage(link.dataset.view);
  });
});

/* =====================================
   QUICK ACTIONS
===================================== */

getElement("quickBorrow")?.addEventListener("click", () => {
  showPage("borrow");
});

getElement("quickScan")?.addEventListener("click", () => {
  showToast("QR scanner ay hindi pa naka-enable sa bersyong ito.");
});

/* =====================================
   INITIAL DISPLAY
===================================== */

renderEquipment();
renderDashboard();
renderBorrowings();
renderHistory();
renderNotifications();
renderBorrowEquipmentOptions();

console.log("E-BORROW script loaded successfully.");


/* =====================================
   E-BORROW BUTTON AND NAVIGATION FIX
===================================== */

// ADMIN LOGIN
document.getElementById("adminLoginButton")?.addEventListener("click", () => {
  if (isAdmin) {
    showToast("Naka-login ka na bilang admin.");
    return;
  }

  document.getElementById("adminDialog")?.showModal();
});

// ADMIN LOGOUT
document.getElementById("adminLogoutButton")?.addEventListener("click", async () => {
  if (!isAdmin) return;

  try {
    await signOut(auth);
    showToast("Admin logged out.");
  } catch (error) {
    console.error(error);
    showToast("Hindi matagumpay ang logout.");
  }
});

// SHOW CORRECT ADMIN BUTTONS
function updateAdminControls() {
  const addButton = document.getElementById("addEquipmentButton");
  const loginButton = document.getElementById("adminLoginButton");
  const logoutButton = document.getElementById("adminLogoutButton");

  addButton?.classList.toggle("hidden", !isAdmin);
  loginButton?.classList.toggle("hidden", isAdmin);
  logoutButton?.classList.toggle("hidden", !isAdmin);

  document.querySelectorAll(".admin-only").forEach(element => {
    element.classList.toggle("hidden", !isAdmin);
  });
}

// NAVIGATION
document.querySelectorAll(".nav-link[data-view]").forEach(button => {
  button.addEventListener("click", () => {
    const view = button.dataset.view;

    document.querySelectorAll(".page-view").forEach(page => {
      page.classList.add("hidden");
    });

    document.querySelectorAll(".nav-link").forEach(link => {
      link.classList.remove("active");
    });

    document.getElementById(view + "View")?.classList.remove("hidden");
    button.classList.add("active");

    const titles = {
      dashboard: "Dashboard",
      inventory: "Inventory",
      borrow: "Borrow / Return",
      history: "History",
      notifications: "Notifications"
    };

    document.getElementById("pageTitle").textContent =
      titles[view] || "E-BORROW";
  });
});

// DASHBOARD NAVIGATION BUTTONS
document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => {
    const view = button.dataset.go;
    document.querySelector(`.nav-link[data-view="${view}"]`)?.click();
  });
});

// MODAL CLOSE BUTTONS
document.querySelectorAll("[data-close]").forEach(button => {
  button.addEventListener("click", () => {
    document.getElementById(button.dataset.close)?.close();
  });
});

// INITIAL BUTTON STATE
updateAdminControls();

console.log("E-BORROW button fixes loaded.");
