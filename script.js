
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
  orderBy,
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
   HELPER FUNCTIONS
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

  setTimeout(() => {
    toast.classList.remove("show");
  }, 3000);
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
  ) {
    return "Unavailable";
  }

  if (getAvailable(item) <= 0) {
    return "Borrowed";
  }

  return "Available";
}

function isBorrowingActive(record) {
  return record.status === "Borrowed";
}

function isPending(record) {
  return record.status === "Pending";
}

/* =====================================
   AUTHENTICATION
===================================== */

onAuthStateChanged(auth, async user => {
  currentUser = user;

  if (!user) {
    isAdmin = false;
    stopBorrowingListener();

    try {
      await signInAnonymously(auth);
    } catch (error) {
      console.error("Anonymous authentication:", error);
      showToast("Hindi makakonekta sa Firebase Authentication.");
    }

    updateAccountDisplay();
    updateAdminControls();
    return;
  }

  isAdmin =
    user.isAnonymous === false &&
    user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  updateAccountDisplay();
  updateAdminControls();

  if (!unsubscribeEquipment) {
    listenToEquipment();
  }

  if (isAdmin) {
    if (!unsubscribeBorrowings) {
      listenToBorrowings();
    }
  } else {
    stopBorrowingListener();
    borrowingList = [];
    renderBorrowings();
    renderHistory();
    renderDashboard();
    renderNotifications();
  }
});

function updateAccountDisplay() {
  const emailElement = getElement("userEmail");

  if (emailElement) {
    emailElement.textContent = isAdmin
      ? ADMIN_EMAIL
      : "Guest Borrower";
  }

  const roleElement = getElement("userRole");

  if (roleElement) {
    roleElement.textContent = isAdmin
      ? "Administrator"
      : "Borrower";
  }

  const signOutButton = getElement("signOutButton");

  if (signOutButton) {
    signOutButton.textContent = isAdmin
      ? "Admin Logout"
      : "Guest Access";

    signOutButton.disabled = !isAdmin;
  }
}

function updateAdminControls() {
  const addButton = getElement("addEquipmentButton");

  if (addButton) {
    addButton.classList.toggle("hidden", !isAdmin);
  }

  document.querySelectorAll(".admin-only").forEach(element => {
    element.classList.toggle("hidden", !isAdmin);
  });

  const adminLoginButtons = document.querySelectorAll("[data-admin-login]");

  adminLoginButtons.forEach(button => {
    button.classList.toggle("hidden", isAdmin);
  });
}

function stopBorrowingListener() {
  if (unsubscribeBorrowings) {
    unsubscribeBorrowings();
    unsubscribeBorrowings = null;
  }
}

/* ADMIN LOGIN */

const adminForm = getElement("adminForm");

if (adminForm) {
  adminForm.addEventListener("submit", async event => {
    event.preventDefault();

    const email = getElement("adminEmail")?.value.trim();
    const password = getElement("adminPassword")?.value;

    if (!email || !password) {
      showToast("Ilagay ang admin email at password.");
      return;
    }

    if (email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
      showToast("Hindi ito ang authorized admin email.");
      return;
    }

    try {
      await signInWithEmailAndPassword(auth, email, password);

      getElement("adminDialog")?.close();
      adminForm.reset();

      showToast("Admin login successful!");
    } catch (error) {
      console.error(error);
      showToast("Hindi makapag-login. Suriin ang email at password.");
    }
  });
}

/* ADMIN LOGOUT */

getElement("signOutButton")?.addEventListener("click", async () => {
  if (!isAdmin) {
    showToast("Guest access ay walang kailangang i-logout.");
    return;
  }

  try {
    await signOut(auth);
    showToast("Admin logged out.");
  } catch (error) {
    console.error(error);
    showToast("Hindi matagumpay ang logout.");
  }
});

/* OPEN ADMIN LOGIN */

document.querySelectorAll("[data-admin-login]").forEach(button => {
  button.addEventListener("click", () => {
    if (isAdmin) {
      showToast("Naka-login ka na bilang admin.");
      return;
    }

    getElement("adminDialog")?.showModal();
  });
});

/* =====================================
   FIRESTORE LISTENERS
===================================== */

function listenToEquipment() {
  const equipmentQuery = query(
    collection(db, "equipment"),
    orderBy("createdAt", "desc")
  );

  unsubscribeEquipment = onSnapshot(
    equipmentQuery,
    snapshot => {
      equipmentList = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
      }));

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
  if (!isAdmin) return;

  const borrowingQuery = query(
    collection(db, "borrowings"),
    orderBy("borrowDate", "desc")
  );

  unsubscribeBorrowings = onSnapshot(
    borrowingQuery,
    snapshot => {
      borrowingList = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
      }));

      renderBorrowings();
      renderHistory();
      renderDashboard();
      renderNotifications();
    },
    error => {
      console.error("Borrowings listener:", error);
      showToast("Hindi ma-load ang borrowing records. Suriin ang Rules.");
    }
  );
}

/* =====================================
   INVENTORY DISPLAY
===================================== */

function renderEquipment() {
  const container = getElement("inventoryContainer");
  if (!container) return;

  const search = (
    getElement("searchInput")?.value || ""
  ).toLowerCase();

  const category = getElement("filterCategory")?.value || "";
  const status = getElement("filterStatus")?.value || "";

  const filtered = equipmentList.filter(item => {
    const matchesSearch =
      (item.name || "").toLowerCase().includes(search) ||
      (item.category || "").toLowerCase().includes(search);

    const matchesCategory =
      !category || item.category === category;

    const matchesStatus =
      !status || getStatus(item) === status;

    return matchesSearch && matchesCategory && matchesStatus;
  });

  if (!filtered.length) {
    container.innerHTML = `
      <div class="empty-state">
        <strong>Walang equipment na nakita.</strong>
        Subukang baguhin ang search o filter.
      </div>
    `;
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
        }">
          ${getStatus(item)}
        </span>

        ${
          isAdmin
            ? `
              <div style="display:flex;gap:8px;margin-top:14px;">
                <button class="secondary-button" data-edit="${escapeHTML(item.id)}">
                  Edit
                </button>
                <button class="danger-button" data-delete="${escapeHTML(item.id)}">
                  Delete
                </button>
              </div>
            `
            : ""
        }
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
    (sum, item) => sum + Number(item.quantity || 0),
    0
  );

  const availableItems = equipmentList.reduce(
    (sum, item) => sum + getAvailable(item),
    0
  );

  const borrowedItems = borrowingList
    .filter(isBorrowingActive)
    .reduce(
      (sum, item) => sum + Number(item.quantity || 0),
      0
    );

  if (getElement("totalItems")) {
    getElement("totalItems").textContent = totalItems;
  }

  if (getElement("totalQuantity")) {
    getElement("totalQuantity").textContent = totalQuantity;
  }

  if (getElement("availableItems")) {
    getElement("availableItems").textContent = availableItems;
  }

  if (getElement("borrowedItems")) {
    getElement("borrowedItems").textContent = borrowedItems;
  }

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

  const active = borrowingList.filter(isBorrowingActive);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const overdue = active.filter(record => {
    if (!record.dueDate) return false;
    const due = new Date(record.dueDate + "T00:00:00");
    return due < today;
  }).length;

  const dueToday = active.filter(record => {
    if (!record.dueDate) return false;
    const due = new Date(record.dueDate + "T00:00:00");
    return due.getTime() === today.getTime();
  }).length;

  if (getElement("overdueCount")) {
    getElement("overdueCount").textContent = overdue;
  }

  if (getElement("dueTodayCount")) {
    getElement("dueTodayCount").textContent = dueToday;
  }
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
        <option value="${escapeHTML(item.id)}">
          ${escapeHTML(item.name)} — ${getAvailable(item)} available
        </option>
      `).join("")}
  `;

  if (equipmentList.some(item => item.id === previousValue)) {
    select.value = previousValue;
  }
}

/* =====================================
   BORROW REQUEST
   Borrower submits Pending request only.
   No stock deduction here.
===================================== */

const borrowForm = getElement("borrowForm");

if (borrowForm) {
  borrowForm.addEventListener("submit", async event => {
    event.preventDefault();

    if (!currentUser) {
      showToast("Sandali, kumokonekta pa ang system.");
      return;
    }

    const borrowerName = getElement("borrowerName")?.value.trim();
    const borrowerId = getElement("borrowerId")?.value.trim();
    const borrowerContact = getElement("borrowerContact")?.value.trim();
    const equipmentId = getElement("borrowEquipment")?.value;
    const quantity = Number(getElement("borrowQuantity")?.value);
    const dueDate = getElement("dueDate")?.value;

    if (
      !borrowerName ||
      !borrowerId ||
      !equipmentId ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      !dueDate
    ) {
      showToast("Pakikumpleto ang borrow form.");
      return;
    }

    const selectedEquipment = equipmentList.find(
      item => item.id === equipmentId
    );

    if (!selectedEquipment) {
      showToast("Hindi makita ang napiling equipment.");
      return;
    }

    if (
      getAvailable(selectedEquipment) < quantity ||
      getStatus(selectedEquipment) === "Unavailable"
    ) {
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
      // Dapat eksaktong tumugma ang fields sa Firestore Rules.
      await addDoc(collection(db, "borrowings"), {
        borrowerName,
        borrowerId,
        borrowerContact: borrowerContact || "",
        equipmentId,
        equipmentName: selectedEquipment.name,
        quantity,
        borrowDate: new Date().toISOString().slice(0, 10),
        dueDate,
        status: "Pending"
      });

      borrowForm.reset();

      showToast("Naipadala ang borrow request! Hintayin ang approval ng admin.");
    } catch (error) {
      console.error("Borrow request error:", error);
      showToast(error.message || "Hindi naipadala ang borrow request.");
    }
  });
}

/* =====================================
   ADMIN: PENDING AND ACTIVE BORROWINGS
===================================== */

function renderBorrowings() {
  const tbody = getElement("activeBorrowingsBody");
  if (!tbody) return;

  if (!isAdmin) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="empty-state">
          Ang borrowing records ay makikita lamang ng admin.
        </td>
      </tr>
    `;
    return;
  }

  const records = borrowingList.filter(record =>
    isPending(record) || isBorrowingActive(record)
  );

  if (!records.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="empty-state">
          Walang pending requests o active borrow records.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = records.map(record => `
    <tr>
      <td>${escapeHTML(record.borrowerName)}</td>
      <td>${escapeHTML(record.equipmentName)}</td>
      <td>${Number(record.quantity || 0)}</td>
      <td>${formatDate(record.borrowDate)}</td>
      <td>${formatDate(record.dueDate)}</td>
      <td>
        <span class="status-badge ${
          isPending(record) ? "unavailable" : "borrowed"
        }">
          ${escapeHTML(record.status)}
        </span>
      </td>
      <td>
        ${
          isPending(record)
            ? `<button class="secondary-button" data-approve="${escapeHTML(record.id)}">Approve</button>`
            : `<button class="secondary-button" data-return="${escapeHTML(record.id)}">Return</button>`
        }
      </td>
    </tr>
  `).join("");
}

/* =====================================
   ADMIN: APPROVE BORROW REQUEST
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
        throw new Error("Hindi makita ang borrow request.");
      }

      const borrowing = borrowingSnapshot.data();

      if (borrowing.status !== "Pending") {
        throw new Error("Ang request na ito ay naproseso na.");
      }

      const equipmentRef = doc(db, "equipment", borrowing.equipmentId);
      const equipmentSnapshot = await transaction.get(equipmentRef);

      if (!equipmentSnapshot.exists()) {
        throw new Error("Hindi makita ang equipment.");
      }

      const equipment = equipmentSnapshot.data();

      const available = Number(
        equipment.availableQuantity ?? equipment.quantity ?? 0
      );

      const quantity = Number(borrowing.quantity || 0);

      if (
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        available < quantity
      ) {
        throw new Error("Hindi sapat ang available quantity.");
      }

      if (
        equipment.condition === "Damaged" ||
        equipment.condition === "Needs Repair"
      ) {
        throw new Error("Hindi maaaring hiramin ang equipment na ito.");
      }

      transaction.update(equipmentRef, {
        availableQuantity: available - quantity,
        updatedAt: serverTimestamp()
      });

      transaction.update(borrowingRef, {
        status: "Borrowed",
        approvedAt: serverTimestamp()
      });
    });

    showToast("Na-approve ang borrow request.");
  } catch (error) {
    console.error("Approve error:", error);
    showToast(error.message || "Hindi ma-approve ang request.");
  }
}

/* =====================================
   ADMIN: RETURN EQUIPMENT
===================================== */

async function returnEquipment(borrowingId) {
  if (!isAdmin) {
    showToast("Admin lamang ang maaaring mag-record ng return.");
    return;
  }

  const record = borrowingList.find(item => item.id === borrowingId);

  if (!record || !isBorrowingActive(record)) {
    showToast("Hindi makita ang active borrowing record.");
    return;
  }

  try {
    const borrowingRef = doc(db, "borrowings", borrowingId);
    const equipmentRef = doc(db, "equipment", record.equipmentId);

    await runTransaction(db, async transaction => {
      const borrowingSnapshot = await transaction.get(borrowingRef);
      const equipmentSnapshot = await transaction.get(equipmentRef);

      if (!borrowingSnapshot.exists()) {
        throw new Error("Borrowing record not found.");
      }

      if (!equipmentSnapshot.exists()) {
        throw new Error("Equipment record not found.");
      }

      const borrowing = borrowingSnapshot.data();

      if (borrowing.status !== "Borrowed") {
        throw new Error("Naibalik na o hindi pa approved ang request.");
      }

      const equipment = equipmentSnapshot.data();

      const available = Number(
        equipment.availableQuantity ?? equipment.quantity ?? 0
      );

      const total = Number(equipment.quantity || 0);
      const quantity = Number(borrowing.quantity || 0);

      transaction.update(equipmentRef, {
        availableQuantity: Math.min(total, available + quantity),
        updatedAt: serverTimestamp()
      });

      transaction.update(borrowingRef, {
        status: "Returned",
        returnedAt: serverTimestamp()
      });
    });

    showToast("Matagumpay na naitala ang return.");
  } catch (error) {
    console.error("Return error:", error);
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
      <tr>
        <td colspan="7" class="empty-state">
          Ang borrowing history ay admin lamang ang makakakita.
        </td>
      </tr>
    `;
    return;
  }

  if (!borrowingList.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="empty-state">Wala pang history.</td>
      </tr>
    `;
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
        <span class="status-badge ${
          record.status === "Returned" ? "" : "borrowed"
        }">
          ${escapeHTML(record.status)}
        </span>
      </td>
    </tr>
  `).join("");
}

/* EXPORT HISTORY */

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
    [
      "Borrower",
      "Borrower ID",
      "Contact",
      "Equipment",
      "Quantity",
      "Borrow Date",
      "Due Date",
      "Return Date",
      "Status"
    ],
    ...borrowingList.map(record => [
      record.borrowerName,
      record.borrowerId,
      record.borrowerContact,
      record.equipmentName,
      record.quantity,
      record.borrowDate,
      record.dueDate,
      formatDate(record.returnedAt),
      record.status
    ])
  ];

  const csv = rows.map(row =>
    row.map(value =>
      `"${String(value ?? "").replace(/"/g, '""')}"`
    ).join(",")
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
    container.innerHTML = `
      <div class="empty-state">
        Ang borrowing notifications ay admin lamang ang makakakita.
      </div>
    `;

    const badge = getElement("notificationBadge");
    if (badge) {
      badge.textContent = "0";
      badge.classList.add("hidden");
    }

    return;
  }

  const active = borrowingList.filter(isBorrowingActive);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const notices = [];

  borrowingList.filter(isPending).forEach(record => {
    notices.push({
      title: "New borrow request",
      message: `${record.borrowerName} requested ${record.equipmentName}.`
    });
  });

  active.forEach(record => {
    if (!record.dueDate) return;

    const due = new Date(record.dueDate + "T00:00:00");
    const overdue = due < today;
    const dueToday = due.getTime() === today.getTime();

    if (overdue) {
      notices.push({
        title: "Overdue equipment",
        message: `${record.equipmentName} borrowed by ${record.borrowerName} is overdue.`
      });
    } else if (dueToday) {
      notices.push({
        title: "Due today",
        message: `${record.equipmentName} borrowed by ${record.borrowerName} is due today.`
      });
    }
  });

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
   IMAGE COMPRESSION AND UPLOAD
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

      context.drawImage(
        image,
        0,
        0,
        canvas.width,
        canvas.height
      );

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

  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp"
  ];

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

  const imageRef = ref(
    storage,
    `equipment/${equipmentId}.jpg`
  );

  await uploadBytes(imageRef, compressed, {
    contentType: "image/jpeg"
  });

  return await getDownloadURL(imageRef);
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

  const form = getElement("equipmentForm");
  form?.reset();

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

    if (getElement("imagePreview")) {
      getElement("imagePreview").src = item.image || "";
      getElement("imagePreview").classList.toggle("hidden", !item.image);
    }
  } else if (getElement("imagePreview")) {
    getElement("imagePreview").src = "";
    getElement("imagePreview").classList.add("hidden");
  }

  getElement("equipmentDialog")?.showModal();
}

getElement("addEquipmentButton")?.addEventListener("click", () => {
  openEquipmentModal();
});

const equipmentForm = getElement("equipmentForm");

if (equipmentForm) {
  equipmentForm.addEventListener("submit", async event => {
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

    if (
      !name ||
      !category ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      !condition
    ) {
      showToast("Pakikumpleto nang tama ang equipment form.");
      return;
    }

    try {
      if (editingId) {
        const oldItem = equipmentList.find(item => item.id === editingId);

        if (!oldItem) {
          throw new Error("Hindi makita ang equipment.");
        }

        const borrowedQuantity =
          Number(oldItem.quantity || 0) -
          Number(oldItem.availableQuantity ?? oldItem.quantity ?? 0);

        if (quantity < borrowedQuantity) {
          throw new Error("Hindi maaaring mas mababa ang total quantity kaysa sa kasalukuyang hiniram.");
        }

        let image = oldItem.image || "";

        if (selectedImageFile) {
          image = await uploadEquipmentImage(
            selectedImageFile,
            editingId
          );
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
        const newEquipment = await addDoc(
          collection(db, "equipment"),
          {
            name,
            category,
            quantity,
            availableQuantity: quantity,
            condition,
            description,
            image: "",
            createdAt: serverTimestamp()
          }
        );

        if (selectedImageFile) {
          const image = await uploadEquipmentImage(
            selectedImageFile,
            newEquipment.id
          );

          await updateDoc(newEquipment, { image });
        }

        showToast("Nadagdag ang bagong equipment.");
      }

      equipmentForm.reset();
      getElement("equipmentDialog")?.close();
      selectedImageFile = null;
      editingId = null;
    } catch (error) {
      console.error(error);
      showToast(error.message || "Hindi na-save ang equipment.");
    }
  });
}

/* =====================================
   EDIT, DELETE, APPROVE AND RETURN
===================================== */

document.addEventListener("click", async event => {
  const editButton = event.target.closest("[data-edit]");
  const deleteButton = event.target.closest("[data-delete]");
  const approveButton = event.target.closest("[data-approve]");
  const returnButton = event.target.closest("[data-return]");

  if (editButton) {
    if (!isAdmin) {
      showToast("Admin lamang ang maaaring mag-edit.");
      return;
    }

    const item = equipmentList.find(
      equipment => equipment.id === editButton.dataset.edit
    );

    if (item) openEquipmentModal(item);
  }

  if (deleteButton) {
    if (!isAdmin) {
      showToast("Admin lamang ang maaaring mag-delete.");
      return;
    }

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

    if (!confirm(`Sigurado ka bang i-delete ang ${item.name}?`)) {
      return;
    }

    try {
      await deleteDoc(doc(db, "equipment", id));

      if (item.image) {
        try {
          await deleteObject(ref(storage, `equipment/${id}.jpg`));
        } catch (imageError) {
          console.warn("Image deletion skipped:", imageError);
        }
      }

      showToast("Na-delete ang equipment.");
    } catch (error) {
      console.error(error);
      showToast("Hindi ma-delete ang equipment.");
    }
  }

  if (approveButton) {
    if (confirm("Sigurado ka bang i-approve ang borrow request na ito?")) {
      await approveBorrowing(approveButton.dataset.approve);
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

document.querySelectorAll(".nav-link").forEach(link => {
  link.addEventListener("click", () => {
    const target = link.dataset.page || link.dataset.target;

    if (!target) return;

    document.querySelectorAll(".nav-link").forEach(item => {
      item.classList.remove("active");
    });

    link.classList.add("active");

    document.querySelectorAll(".page-view").forEach(page => {
      page.classList.add("hidden");
    });

    const targetPage =
      document.getElementById(target) ||
      document.getElementById(target + "Page");

    if (targetPage) {
      targetPage.classList.remove("hidden");
    }
  });
});

/* =====================================
   QUICK ACTIONS
===================================== */

getElement("quickAdd")?.addEventListener("click", () => {
  openEquipmentModal();
});

getElement("quickBorrow")?.addEventListener("click", () => {
  document.querySelector('[data-page="borrow"]')?.click();
});

getElement("quickScan")?.addEventListener("click", () => {
  showToast("QR scanner ay hindi pa naka-enable sa bersyong ito.");
});

/* =====================================
   INITIAL SETUP
===================================== */

renderEquipment();
renderDashboard();
renderBorrowings();
renderHistory();
renderNotifications();

console.log("E-BORROW script loaded successfully.");


/* =====================================
   E-BORROW BUTTON FIX
   Navigation, Admin Login/Logout,
   Modal Close and Dashboard Buttons
===================================== */

// NAVIGATION
function ebShowPage(view) {
  const page = document.getElementById(view + "View");

  if (!page) {
    console.warn("Page not found:", view);
    return;
  }

  document.querySelectorAll(".page-view").forEach(section => {
    section.classList.add("hidden");
  });

  page.classList.remove("hidden");

  document.querySelectorAll(".nav-link[data-view]").forEach(button => {
    button.classList.toggle("active", button.dataset.view === view);
  });

  const titles = {
    dashboard: "Dashboard",
    inventory: "Inventory",
    borrow: "Borrow / Return",
    history: "History",
    notifications: "Notifications"
  };

  const title = document.getElementById("pageTitle");
  if (title) title.textContent = titles[view] || "E-BORROW";
}

// FIX ADMIN BUTTON VISIBILITY
function ebUpdateAdminButtons() {
  const login = document.getElementById("adminLoginButton");
  const logout = document.getElementById("adminLogoutButton");
  const add = document.getElementById("addEquipmentButton");

  if (login) login.classList.toggle("hidden", isAdmin);
  if (logout) logout.classList.toggle("hidden", !isAdmin);
  if (add) add.classList.toggle("hidden", !isAdmin);
}

// UPDATE BUTTONS WHEN AUTH CHANGES
onAuthStateChanged(auth, () => {
  ebUpdateAdminButtons();
});

// ALL BUTTON CLICK FIXES
document.addEventListener("click", async function(event) {
  const nav = event.target.closest("[data-view]");
  const go = event.target.closest("[data-go]");
  const login = event.target.closest("#adminLoginButton");
  const logout = event.target.closest("#adminLogoutButton");
  const close = event.target.closest("[data-close]");

  // Sidebar navigation
  if (nav) {
    ebShowPage(nav.dataset.view);
    return;
  }

  // Dashboard browse buttons
  if (go) {
    ebShowPage(go.dataset.go);
    return;
  }

  // Admin login
  if (login) {
    if (isAdmin) {
      showToast("Naka-login ka na bilang admin.");
    } else {
      document.getElementById("adminDialog")?.showModal();
    }
    return;
  }

  // Admin logout
  if (logout) {
    if (!isAdmin) return;

    try {
      await signOut(auth);
      showToast("Admin logged out.");
    } catch (error) {
      console.error("Logout error:", error);
      showToast("Hindi matagumpay ang logout.");
    }
    return;
  }

  // Close modal buttons
  if (close) {
    const dialog = document.getElementById(close.dataset.close);
    if (dialog) dialog.close();
  }
});

// INITIAL BUTTON VISIBILITY
ebUpdateAdminButtons();

console.log("E-BORROW button fixes loaded.");
