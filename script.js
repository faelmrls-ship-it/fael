import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";

import {
  getFirestore,
  collection,
  addDoc,
  doc,
  updateDoc,
  deleteDoc,
  onSnapshot,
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
let previewObjectUrl = null;

let unsubscribeEquipment = null;
let unsubscribeBorrowings = null;

/* =====================================
   HELPERS
===================================== */

const $ = id => document.getElementById(id);

function showToast(message) {
  const toast = $("toast");

  if (!toast) {
    alert(message);
    return;
  }

  toast.textContent = message;
  toast.classList.add("show");

  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    toast.classList.remove("show");
  }, 3000);
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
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

function isActive(record) {
  return record.status === "Borrowed";
}

function todayString() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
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
      console.error("Anonymous authentication error:", error);
      showToast("Hindi makakonekta sa Firebase Authentication. Suriin kung enabled ang Anonymous sign-in.");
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

function updateAccountDisplay() {
  if ($("userEmail")) {
    $("userEmail").textContent = isAdmin
      ? ADMIN_EMAIL
      : "Guest Borrower";
  }

  if ($("userRole")) {
    $("userRole").textContent = isAdmin
      ? "Administrator"
      : "Borrower Access";
  }
}

function updateAdminControls() {
  $("adminLoginButton")?.classList.toggle("hidden", isAdmin);
  $("adminLogoutButton")?.classList.toggle("hidden", !isAdmin);
  $("addEquipmentButton")?.classList.toggle("hidden", !isAdmin);

  document.querySelectorAll(".admin-only").forEach(element => {
    element.classList.toggle("hidden", !isAdmin);
  });
}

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
  if (!unsubscribeEquipment) {
    listenToEquipment();
  }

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

/* ADMIN LOGIN */

$("adminLoginButton")?.addEventListener("click", () => {
  if (isAdmin) {
    showToast("Naka-login ka na bilang admin.");
    return;
  }

  $("adminDialog")?.showModal();
});

/* ADMIN LOGOUT */

$("adminLogoutButton")?.addEventListener("click", async () => {
  if (!isAdmin) return;

  try {
    await signOut(auth);
    showToast("Matagumpay ang admin logout.");
  } catch (error) {
    console.error(error);
    showToast("Hindi matagumpay ang logout.");
  }
});

/* ADMIN LOGIN FORM */

$("adminForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  const email = $("adminEmail")?.value.trim();
  const password = $("adminPassword")?.value;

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

    $("adminDialog")?.close();
    $("adminForm")?.reset();

    showToast("Admin login successful!");
  } catch (error) {
    console.error("Admin login error:", error);

    if (error.code === "auth/invalid-credential" ||
        error.code === "auth/wrong-password" ||
        error.code === "auth/user-not-found") {
      showToast("Mali ang admin email o password.");
    } else {
      showToast("Hindi makapag-login. Suriin ang Firebase Authentication.");
    }
  }
});

/* =====================================
   MODAL CLOSE BUTTONS
===================================== */

document.addEventListener("click", event => {
  const button = event.target.closest("[data-close]");
  if (!button) return;

  const dialog = $(button.dataset.close);

  if (dialog?.open) {
    dialog.close();
  }
});

/* =====================================
   FIRESTORE LISTENERS
===================================== */

function listenToEquipment() {
  unsubscribeEquipment = onSnapshot(
    collection(db, "equipment"),
    snapshot => {
      equipmentList = snapshot.docs.map(document => ({
        id: document.id,
        ...document.data()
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
      console.error("Equipment listener error:", error);
      showToast("Hindi ma-load ang inventory. Suriin ang Firestore Rules.");
    }
  );
}

function listenToBorrowings() {
  unsubscribeBorrowings = onSnapshot(
    collection(db, "borrowings"),
    snapshot => {
      borrowingList = snapshot.docs.map(document => ({
        id: document.id,
        ...document.data()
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
      console.error("Borrowings listener error:", error);
      showToast("Hindi ma-load ang borrowing records. Suriin ang Firestore Rules.");
    }
  );
}

/* =====================================
   INVENTORY DISPLAY
===================================== */

function renderEquipment() {
  const container = $("inventoryContainer");
  if (!container) return;

  const search = ($("searchInput")?.value || "").toLowerCase();
  const category = $("filterCategory")?.value || "";
  const status = $("filterStatus")?.value || "";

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
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(item => {
    const itemStatus = getStatus(item);

    return `
      <article class="equipment-card">
        <img
          class="equipment-image"
          src="${escapeHTML(item.image || "https://placehold.co/600x400?text=Equipment")}"
          alt="${escapeHTML(item.name)}"
          loading="lazy"
        >

        <div class="equipment-info">
          <h3>${escapeHTML(item.name)}</h3>
          <p>Category: ${escapeHTML(item.category || "Other")}</p>
          <p>Condition: ${escapeHTML(item.condition || "Good")}</p>
          <p>Available: ${getAvailable(item)} / ${Number(item.quantity || 0)}</p>

          <span class="status-badge ${
            itemStatus === "Borrowed" ? "borrowed" :
            itemStatus === "Unavailable" ? "unavailable" : ""
          }">${itemStatus}</span>

          ${isAdmin ? `
            <div style="display:flex;gap:8px;margin-top:14px;">
              <button class="secondary-button" data-edit="${escapeHTML(item.id)}">
                Edit
              </button>
              <button class="danger-button" data-delete="${escapeHTML(item.id)}">
                Delete
              </button>
            </div>
          ` : ""}
        </div>
      </article>
    `;
  }).join("");
}

$("searchInput")?.addEventListener("input", renderEquipment);
$("filterCategory")?.addEventListener("change", renderEquipment);
$("filterStatus")?.addEventListener("change", renderEquipment);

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
    .filter(isActive)
    .reduce((sum, item) => sum + Number(item.quantity || 0), 0);

  if ($("totalItems")) $("totalItems").textContent = totalItems;
  if ($("totalQuantity")) $("totalQuantity").textContent = totalQuantity;
  if ($("availableItems")) $("availableItems").textContent = availableItems;
  if ($("borrowedItems")) $("borrowedItems").textContent = borrowedItems;

  const recent = $("recentEquipment");

  if (recent) {
    recent.innerHTML = equipmentList.length
      ? equipmentList.slice(0, 5).map(item => `
          <div class="notification-item">
            <div>
              <p><strong>${escapeHTML(item.name)}</strong></p>
              <small>
                ${escapeHTML(item.category || "Other")}
                · Available: ${getAvailable(item)}
              </small>
            </div>
          </div>
        `).join("")
      : `<div class="empty-state">Wala pang equipment.</div>`;
  }
}

/* =====================================
   BORROW EQUIPMENT DROPDOWN
===================================== */

function renderBorrowEquipmentOptions() {
  const select = $("borrowEquipment");
  if (!select) return;

  const previousValue = select.value;

  select.innerHTML = `
    <option value="">Select equipment</option>
    ${equipmentList
      .filter(item =>
        getAvailable(item) > 0 &&
        getStatus(item) !== "Unavailable"
      )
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
===================================== */

$("borrowForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser) {
    showToast("Sandali, kumokonekta pa ang system.");
    return;
  }

  const borrowerName = $("borrowerName")?.value.trim();
  const borrowerId = $("borrowerId")?.value.trim();
  const borrowerContact = $("borrowerContact")?.value.trim() || "";
  const equipmentId = $("borrowEquipment")?.value;
  const quantity = Number($("borrowQuantity")?.value);
  const dueDate = $("dueDate")?.value;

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

  const item = equipmentList.find(equipment => equipment.id === equipmentId);

  if (!item) {
    showToast("Hindi makita ang napiling equipment.");
    return;
  }

  if (
    getStatus(item) === "Unavailable" ||
    quantity > getAvailable(item)
  ) {
    showToast("Hindi sapat ang available equipment.");
    return;
  }

  if (dueDate < todayString()) {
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
      borrowDate: todayString(),
      dueDate,
      status: "Pending"
    });

    $("borrowForm").reset();
    showToast("Naipadala ang request! Hintayin ang approval ng admin.");
  } catch (error) {
    console.error("Borrow request error:", error);
    showToast("Hindi naipadala ang request. Suriin ang Firestore Rules at Authentication.");
  }
});

/* =====================================
   ACTIVE BORROWINGS TABLE
===================================== */

function renderBorrowings() {
  const tbody = $("activeBorrowingsBody");
  if (!tbody) return;

  if (!isAdmin) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6">Admin lamang ang maaaring tumingin sa borrowing records.</td>
      </tr>
    `;
    return;
  }

  const activeRecords = borrowingList.filter(record =>
    record.status === "Pending" ||
    record.status === "Borrowed"
  );

  if (!activeRecords.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6">Walang active borrowing o pending request.</td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = activeRecords.map(record => `
    <tr>
      <td>${escapeHTML(record.borrowerName)}</td>
      <td>${escapeHTML(record.equipmentName)}</td>
      <td>${Number(record.quantity || 0)}</td>
      <td>${formatDate(record.dueDate)}</td>
      <td>
        <span class="status-badge ${
          record.status === "Pending" ? "" : "borrowed"
        }">
          ${escapeHTML(record.status)}
        </span>
      </td>
      <td>
        ${record.status === "Pending"
          ? `
            <button class="primary-button" data-approve="${escapeHTML(record.id)}">
              Approve
            </button>
            <button class="danger-button" data-reject="${escapeHTML(record.id)}">
              Reject
            </button>
          `
          : `
            <button class="secondary-button" data-return="${escapeHTML(record.id)}">
              Return
            </button>
          `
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
      const available = Number(
        item.availableQuantity ?? item.quantity ?? 0
      );

      if (available < Number(record.quantity)) {
        throw new Error("Hindi sapat ang available quantity.");
      }

      if (
        item.condition === "Damaged" ||
        item.condition === "Needs Repair"
      ) {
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
    console.error("Approval error:", error);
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
    console.error("Reject error:", error);
    showToast(error.message || "Hindi ma-reject ang request.");
  }
}

/* =====================================
   RETURN EQUIPMENT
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
      const total = Number(item.quantity ?? 0);
      const returnedQuantity = Number(record.quantity || 0);

      transaction.update(equipmentRef, {
        availableQuantity: Math.min(total, available + returnedQuantity)
      });

      transaction.update(borrowingRef, {
        status: "Returned",
        returnedAt: serverTimestamp()
      });
    });

    showToast("Matagumpay na naibalik ang equipment.");
  } catch (error) {
    console.error("Return error:", error);
    showToast(error.message || "Hindi matagumpay ang return.");
  }
}

/* =====================================
   BORROWING HISTORY
===================================== */

function renderHistory() {
  const tbody = $("historyBody");
  if (!tbody) return;

  if (!isAdmin) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6">Admin lamang ang maaaring tumingin sa history.</td>
      </tr>
    `;
    return;
  }

  if (!borrowingList.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6">Wala pang history.</td>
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
      <td>
        <span class="status-badge ${
          record.status === "Borrowed" ? "borrowed" : ""
        }">
          ${escapeHTML(record.status)}
        </span>
      </td>
    </tr>
  `).join("");
}

/* EXPORT HISTORY */

$("exportHistory")?.addEventListener("click", () => {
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
  const container = $("notificationsContainer");
  if (!container) return;

  if (!isAdmin) {
    container.innerHTML = `
      <div class="empty-state">
        Admin lamang ang maaaring tumingin sa borrowing alerts.
      </div>
    `;

    if ($("notificationBadge")) {
      $("notificationBadge").textContent = "0";
      $("notificationBadge").classList.add("hidden");
    }

    return;
  }

  const today = todayString();

  const notices = borrowingList
    .filter(isActive)
    .map(record => {
      if (!record.dueDate) return null;

      if (record.dueDate < today) {
        return {
          title: "Overdue equipment",
          message: `${record.equipmentName} — ${record.borrowerName}`
        };
      }

      if (record.dueDate === today) {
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

  const badge = $("notificationBadge");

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
    if (!file || !file.type.startsWith("image/")) {
      reject(new Error("Image file lamang ang puwedeng i-upload."));
      return;
    }

    const image = new Image();
    const objectURL = URL.createObjectURL(file);

    image.onload = () => {
      const maxWidth = 600;
      const scale = Math.min(1, maxWidth / image.width);

      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);

      const context = canvas.getContext("2d");

      if (!context) {
        URL.revokeObjectURL(objectURL);
        reject(new Error("Hindi ma-process ang image."));
        return;
      }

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

        // Keep the image safely below Firestore's 1 MiB document limit.
        if (blob.size > 700 * 1024) {
          reject(new Error(
            "Masyadong malaki ang compressed image. Pumili ng mas maliit na larawan."
          ));
          return;
        }

        resolve(blob);
      }, "image/jpeg", 0.55);
    };

    image.onerror = () => {
      URL.revokeObjectURL(objectURL);
      reject(new Error("Hindi mabasa ang image."));
    };

    image.src = objectURL;
  });
}
/* =====================================
   SAVE IMAGE AS BASE64 IN FIRESTORE
===================================== */

async function uploadEquipmentImage(file) {
  const compressed = await compressImage(file);

  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("Hindi ma-convert ang image."));
        return;
      }

      resolve(reader.result);
    };

    reader.onerror = () => {
      reject(new Error("Hindi ma-convert ang image."));
    };

    reader.readAsDataURL(compressed);
  });
}

/* =====================================
   IMAGE PREVIEW - FIXED
===================================== */


/* =====================================
   IMAGE PREVIEW - FIXED
===================================== */


/* =====================================
   IMAGE PREVIEW - FIXED
===================================== */

function clearImagePreview() {
  const preview = $("imagePreview");

  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }

  if (preview) {
    preview.onload = null;
    preview.onerror = null;
    preview.removeAttribute("src");
    preview.classList.add("hidden");
    preview.style.display = "none";
  }
}

function showImagePreview(source) {
  const preview = $("imagePreview");

  if (!preview || !source) {
    clearImagePreview();
    return;
  }

  preview.onload = () => {
    preview.classList.remove("hidden");
    preview.style.display = "block";
  };

  preview.onerror = () => {
    clearImagePreview();
    showToast("Hindi maipakita ang larawan. Subukan ang ibang image.");
    console.error("Image preview loading failed.");
  };

  preview.src = source;
}

/* IMAGE FILE SELECTION */

$("equipmentImage")?.addEventListener("change", event => {
  const file = event.target.files?.[0];

  selectedImageFile = null;
  clearImagePreview();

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
  previewObjectUrl = URL.createObjectURL(file);

  showImagePreview(previewObjectUrl);
});

/* =====================================
   UPLOAD IMAGE TO FIREBASE STORAGE
===================================== */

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
   ADD / EDIT EQUIPMENT MODAL
===================================== */

function openEquipmentModal(item = null) {
  if (!isAdmin) {
    showToast("Admin lamang ang maaaring mag-manage ng equipment.");
    return;
  }

  editingId = item?.id || null;
  selectedImageFile = null;

  $("equipmentForm")?.reset();

  clearImagePreview();

  if ($("equipmentModalTitle")) {
    $("equipmentModalTitle").textContent =
      item ? "Edit Equipment" : "Add Equipment";
  }

  if (item) {
    $("equipmentName").value = item.name || "";
    $("equipmentCategory").value = item.category || "";
    $("equipmentQuantity").value = item.quantity ?? 1;
    $("equipmentCondition").value = item.condition || "Good";
    $("equipmentDescription").value = item.description || "";

    if (item.image) {
      showImagePreview(item.image);
    }
  }

  $("equipmentDialog")?.showModal();
}

/* ADD EQUIPMENT BUTTON */

$("addEquipmentButton")?.addEventListener("click", () => {
  openEquipmentModal();
});

/* SAVE EQUIPMENT */

$("equipmentForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  if (!isAdmin) {
    showToast("Admin lamang ang maaaring magdagdag ng equipment.");
    return;
  }

  const name = $("equipmentName")?.value.trim();
  const category = $("equipmentCategory")?.value;
  const quantity = Number($("equipmentQuantity")?.value);
  const condition = $("equipmentCondition")?.value;
  const description = $("equipmentDescription")?.value.trim();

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

  const saveButton = $("equipmentForm")?.querySelector(
    'button[type="submit"]'
  );

  if (saveButton) {
    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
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
        throw new Error(
          "Hindi maaaring mas mababa ang total quantity kaysa sa kasalukuyang hiniram."
        );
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
  const image = await uploadEquipmentImage(selectedImageFile);
  await updateDoc(newEquipment, { image });
}
          selectedImageFile,
          newEquipment.id
        );

        await updateDoc(newEquipment, { image });
      }

      showToast("Nadagdag ang bagong equipment.");
    }

    $("equipmentForm")?.reset();
    $("equipmentDialog")?.close();

    selectedImageFile = null;
    editingId = null;

    if ($("imagePreview")) {
      $("imagePreview").src = "";
      $("imagePreview").classList.add("hidden");
    }
  } catch (error) {
    console.error("Save equipment error:", error);
    showToast(error.message || "Hindi na-save ang equipment.");
  } finally {
    if (saveButton) {
      saveButton.disabled = false;
      saveButton.textContent = "Save Equipment";
    }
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
      (
        record.status === "Borrowed" ||
        record.status === "Pending"
      )
    );

    if (hasActiveBorrowing) {
      showToast(
        "Hindi maaaring i-delete habang may pending o active borrowing."
      );
      return;
    }

    if (!confirm(`Sigurado ka bang i-delete ang ${item.name}?`)) {
      return;
    }

    try {
      await deleteDoc(doc(db, "equipment", id));

      if (item.image) {
        try {
          await deleteObject(
            ref(storage, `equipment/${id}.jpg`)
          );
        } catch (imageError) {
          console.warn("Image deletion skipped:", imageError);
        }
      }

      showToast("Na-delete ang equipment.");
    } catch (error) {
      console.error("Delete equipment error:", error);
      showToast("Hindi ma-delete ang equipment.");
    }
  }

  if (approveButton) {
    if (!isAdmin) return;

    if (confirm("Sigurado ka bang i-approve ang request na ito?")) {
      await approveBorrowing(approveButton.dataset.approve);
    }
  }

  if (rejectButton) {
    if (!isAdmin) return;

    if (confirm("Sigurado ka bang i-reject ang request na ito?")) {
      await rejectBorrowing(rejectButton.dataset.reject);
    }
  }

  if (returnButton) {
    if (!isAdmin) return;

    if (confirm("Sigurado ka bang ibabalik ang equipment na ito?")) {
      await returnEquipment(returnButton.dataset.return);
    }
  }
});

/* =====================================
   SIDEBAR NAVIGATION
===================================== */

function showPage(view) {
  const target = $(view + "View");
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

  if ($("pageTitle")) {
    $("pageTitle").textContent = titles[view] || "E-BORROW";
  }
}

document.querySelectorAll(".nav-link[data-view]").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.view);
  });
});

/* DASHBOARD NAVIGATION BUTTONS */

document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.go);
  });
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

updateAccountDisplay();
updateAdminControls();

console.log("E-BORROW loaded successfully.");

console.log("E-BORROW VERSION: DECEMBER 1 FIX");
