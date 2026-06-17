const REQUEST_TIMEOUT_MS = 15000;
const ADMIN_ROUTE = "/admin/database";
const isGitHubPagesHost = window.location.hostname.endsWith("github.io");
const pathParts = window.location.pathname.split("/").filter(Boolean);
const APP_BASE_PATH = isGitHubPagesHost && pathParts[0] ? `/${pathParts[0]}` : "";
const configuredApiOrigin = window.SARRAFAK_API_ORIGIN?.trim().replace(/\/$/, "");
const isLocalPreview =
  ["localhost", "127.0.0.1"].includes(window.location.hostname) &&
  window.location.port !== "3000";
const isUnconfiguredGitHubPages =
  isGitHubPagesHost && !configuredApiOrigin;
const API_ORIGIN =
  configuredApiOrigin ||
  (isLocalPreview
    ? `${window.location.protocol}//${window.location.hostname}:3000`
    : window.location.origin);

const loginView = document.querySelector("#loginView");
const dashboardView = document.querySelector("#dashboardView");
const adminView = document.querySelector("#adminView");
const topNav = document.querySelector("#topNav");
const adminNavLink = document.querySelector("#adminNavLink");
const loginForm = document.querySelector("#loginForm");
const loginError = document.querySelector("#loginError");
const logoutButton = document.querySelector("#logoutButton");
const revealPin = document.querySelector("#revealPin");
const modalBackdrop = document.querySelector("#modalBackdrop");
const closeModalButton = document.querySelector("#closeModal");
const transactionForm = document.querySelector("#transactionForm");
const transactionAmount = document.querySelector("#transactionAmount");
const transactionError = document.querySelector("#transactionError");
const quickAmounts = document.querySelector("#quickAmounts");
const amountField = document.querySelector("#amountField");
const confirmTransaction = document.querySelector("#confirmTransaction");
const toast = document.querySelector("#toast");
const connectionStatus = document.querySelector("#connectionStatus");
const connectionStatusText = document.querySelector("#connectionStatusText");
const adminSummaryCard = document.querySelector("#adminSummaryCard");
const openAdminPage = document.querySelector("#openAdminPage");
const dashboardClientCount = document.querySelector("#dashboardClientCount");
const dashboardTotalBalance = document.querySelector("#dashboardTotalBalance");
const dashboardLastUpdate = document.querySelector("#dashboardLastUpdate");
const refreshAdminClients = document.querySelector("#refreshAdminClients");
const addClientButton = document.querySelector("#addClientButton");
const adminFiltersForm = document.querySelector("#adminFiltersForm");
const adminSearch = document.querySelector("#adminSearch");
const minBalanceFilter = document.querySelector("#minBalanceFilter");
const maxBalanceFilter = document.querySelector("#maxBalanceFilter");
const adminPageSize = document.querySelector("#adminPageSize");
const adminError = document.querySelector("#adminError");
const adminClientsTable = document.querySelector("#adminClientsTable");
const adminTotalClients = document.querySelector("#adminTotalClients");
const adminTotalBalance = document.querySelector("#adminTotalBalance");
const adminLastUpdate = document.querySelector("#adminLastUpdate");
const adminPaginationInfo = document.querySelector("#adminPaginationInfo");
const previousAdminPage = document.querySelector("#previousAdminPage");
const nextAdminPage = document.querySelector("#nextAdminPage");
const clientDetailsBody = document.querySelector("#clientDetailsBody");
const clientModalBackdrop = document.querySelector("#clientModalBackdrop");
const closeClientModal = document.querySelector("#closeClientModal");
const cancelClientForm = document.querySelector("#cancelClientForm");
const clientForm = document.querySelector("#clientForm");
const clientModalTitle = document.querySelector("#clientModalTitle");
const clientModalDescription = document.querySelector("#clientModalDescription");
const clientAccountNumber = document.querySelector("#clientAccountNumber");
const clientPinFields = document.querySelector("#clientPinFields");
const clientPin = document.querySelector("#clientPin");
const clientConfirmPin = document.querySelector("#clientConfirmPin");
const clientFullName = document.querySelector("#clientFullName");
const clientPhone = document.querySelector("#clientPhone");
const clientBalance = document.querySelector("#clientBalance");
const clientFormError = document.querySelector("#clientFormError");
const saveClientButton = document.querySelector("#saveClientButton");
const deleteModalBackdrop = document.querySelector("#deleteModalBackdrop");
const closeDeleteModal = document.querySelector("#closeDeleteModal");
const cancelDeleteClient = document.querySelector("#cancelDeleteClient");
const confirmDeleteClient = document.querySelector("#confirmDeleteClient");
const deleteModalText = document.querySelector("#deleteModalText");
const deleteClientError = document.querySelector("#deleteClientError");

let currentClient = null;
let currentAction = null;
let toastTimer = null;
let capabilities = { selfDeposit: false, adminTools: false };
let transactionPending = false;
let loginPending = false;
let clientFormPending = false;
let deletePending = false;
let adminLoaded = false;
let clientModalMode = "add";
let editingClient = null;
let deleteTarget = null;

const adminState = {
  clients: [],
  selectedAccountNumber: "",
  page: 1,
  limit: 10,
  totalPages: 1,
  total: 0,
  search: "",
  minBalance: "",
  maxBalance: "",
};

async function apiRequest(path, options = {}) {
  if (isUnconfiguredGitHubPages) {
    setConnectionStatus(false);
    throw new Error(
      "نسخة GitHub Pages غير مدعومة في الوضع الآمن. افتح رابط الخادم مباشرة.",
    );
  }

  const headers = {
    "X-Requested-With": "Sarrafak-Web",
    ...(options.headers || {}),
  };
  if (options.body) headers["Content-Type"] = "application/json";

  let response;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    response = await fetch(`${API_ORIGIN}${path}`, {
      ...options,
      headers,
      credentials: "include",
      signal: controller.signal,
    });
  } catch (error) {
    setConnectionStatus(false);
    if (error.name === "AbortError") {
      throw new Error("انتهت مهلة الاتصال بالخادم. حاول مرة أخرى.");
    }
    throw new Error(
      "تعذر الاتصال بالخادم. تأكد أن الجهاز المستضيف يعمل ومتصل بالشبكة.",
    );
  } finally {
    clearTimeout(timeout);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== "/api/login") {
      clearSession();
      renderRoute();
    }
    throw new Error(data.message || "تعذر إكمال الطلب.");
  }

  setConnectionStatus(true);
  return data;
}

function setConnectionStatus(isConnected) {
  connectionStatus.classList.toggle("offline", !isConnected);
  connectionStatusText.textContent = isConnected ? "متصل بالخادم" : "الخادم غير متصل";
}

function currentRoute() {
  const path = APP_BASE_PATH && window.location.pathname.startsWith(APP_BASE_PATH)
    ? window.location.pathname.slice(APP_BASE_PATH.length) || "/"
    : window.location.pathname;
  return [ADMIN_ROUTE, "/admin/clients"].includes(path)
    ? ADMIN_ROUTE
    : "/";
}

function routeUrl(route) {
  const search = window.location.search || "";
  const base = APP_BASE_PATH || "";
  return route === "/" ? `${base || "/"}${search}` : `${base}${route}${search}`;
}

function navigateTo(route, replace = false) {
  const url = routeUrl(route);
  if (replace) {
    window.history.replaceState({}, "", url);
  } else {
    window.history.pushState({}, "", url);
  }
  renderRoute();
}

function updateNavigation(route = currentRoute()) {
  topNav.classList.toggle("hidden", !currentClient);
  logoutButton.classList.toggle("hidden", !currentClient);
  adminNavLink.classList.toggle("hidden", !capabilities.adminTools);
  document.querySelectorAll("[data-route]").forEach((link) => {
    link.classList.toggle("active", link.dataset.route === route);
  });
}

function clearSession() {
  currentClient = null;
  capabilities = { selfDeposit: false, adminTools: false };
  adminLoaded = false;
  adminState.clients = [];
  adminSummaryCard.classList.add("hidden");
  updateNavigation("/");
}

function useSessionResult(result) {
  currentClient = result.client;
  capabilities = result.capabilities || { selfDeposit: false, adminTools: false };
  document
    .querySelector('[data-action="deposit"]')
    .classList.toggle("hidden", !capabilities.selfDeposit);
  adminSummaryCard.classList.toggle("hidden", !capabilities.adminTools);
  if (capabilities.adminTools) {
    loadAdminSummary().catch(() => {});
  }
}

function formatMoney(amount) {
  return new Intl.NumberFormat("ar-JO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount || 0));
}

function formatDate(date, fallback = "غير متوفر") {
  if (!date) return fallback;
  return new Intl.DateTimeFormat("ar-JO", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(date));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function updateDashboard() {
  if (!currentClient) return;

  document.querySelector("#clientFirstName").textContent =
    currentClient.name.split(" ")[0];
  document.querySelector("#balanceAmount").textContent = formatMoney(
    currentClient.balance,
  );
  document.querySelector("#maskedAccount").textContent =
    `.... ${currentClient.accountNumber.slice(-4)}`;

  const activityList = document.querySelector("#activityList");
  const transactions = [...currentClient.transactions]
    .sort((first, second) => new Date(second.date) - new Date(first.date))
    .slice(0, 5);

  if (!transactions.length) {
    activityList.innerHTML =
      '<div class="empty-state">لا توجد عمليات حتى الآن</div>';
    return;
  }

  activityList.innerHTML = transactions
    .map((transaction) => {
      const isDeposit = transaction.type === "deposit";
      return `
            <div class="activity-item">
                <span class="activity-dot">${isDeposit ? "+" : "-"}</span>
                <span>
                    <strong>${isDeposit ? "إيداع نقدي" : "سحب نقدي"}</strong>
                    <small>${formatDate(transaction.date)}</small>
                </span>
                <span class="activity-amount ${isDeposit ? "" : "withdraw"}">
                    ${isDeposit ? "+" : "-"}${formatMoney(transaction.amount)} د.أ
                </span>
            </div>
        `;
    })
    .join("");
}

function showDashboard() {
  loginView.classList.add("hidden");
  dashboardView.classList.remove("hidden");
  adminView.classList.add("hidden");
  document.querySelector("#todayDate").textContent = new Intl.DateTimeFormat(
    "ar-JO",
    {
      weekday: "long",
      day: "numeric",
      month: "long",
    },
  ).format(new Date());
  updateDashboard();
}

function showLogin() {
  loginForm.reset();
  loginError.textContent = "";
  loginView.classList.remove("hidden");
  dashboardView.classList.add("hidden");
  adminView.classList.add("hidden");
  updateNavigation("/");
}

function renderRoute() {
  const route = currentRoute();
  if (!currentClient) {
    showLogin();
    return;
  }

  if (route === ADMIN_ROUTE && !capabilities.adminTools) {
    showToast("غير مصرح", "هذه الصفحة مخصصة للمدير فقط.");
    navigateTo("/", true);
    return;
  }

  updateNavigation(route);
  if (route === ADMIN_ROUTE) {
    loginView.classList.add("hidden");
    dashboardView.classList.add("hidden");
    adminView.classList.remove("hidden");
    if (!adminLoaded) loadAdminClients().catch(showAdminError);
  } else {
    showDashboard();
  }
}

function openModal(action) {
  currentAction = action;
  transactionForm.reset();
  transactionError.textContent = "";
  quickAmounts.classList.add("hidden");
  amountField.classList.remove("hidden");
  confirmTransaction.classList.remove("hidden");

  const modalIcon = document.querySelector("#modalIcon");
  const modalTitle = document.querySelector("#modalTitle");
  const modalDescription = document.querySelector("#modalDescription");

  if (action === "deposit") {
    modalIcon.textContent = "+";
    modalTitle.textContent = "إيداع مبلغ";
    modalDescription.textContent = "أدخل المبلغ الذي تريد إضافته إلى حسابك";
  } else if (action === "withdraw") {
    modalIcon.textContent = "-";
    modalTitle.textContent = "سحب عادي";
    modalDescription.textContent = "أدخل مبلغًا موجبًا ومن مضاعفات الرقم 5";
  } else if (action === "quick") {
    modalIcon.textContent = "↯";
    modalTitle.textContent = "سحب سريع";
    modalDescription.textContent = "اختر المبلغ الذي تريد سحبه";
    amountField.classList.add("hidden");
    quickAmounts.classList.remove("hidden");
    confirmTransaction.classList.add("hidden");
    quickAmounts.innerHTML = [20, 50, 100, 200, 400, 600, 800, 1000]
      .map(
        (amount) =>
          `<button type="button" data-amount="${amount}">${amount} د.أ</button>`,
      )
      .join("");
  } else {
    modalIcon.textContent = "◫";
    modalTitle.textContent = "رصيدك الحالي";
    modalDescription.textContent = `${formatMoney(currentClient.balance)} د.أ`;
    amountField.classList.add("hidden");
    confirmTransaction.classList.add("hidden");
  }

  modalBackdrop.classList.remove("hidden");
  if (action === "deposit" || action === "withdraw") {
    setTimeout(() => transactionAmount.focus(), 50);
  }
}

function closeModal() {
  modalBackdrop.classList.add("hidden");
  currentAction = null;
}

function showToast(title, message) {
  clearTimeout(toastTimer);
  document.querySelector("#toastTitle").textContent = title;
  document.querySelector("#toastMessage").textContent = message;
  toast.classList.remove("hidden");
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 3500);
}

function showAdminError(error) {
  adminError.textContent = error.message;
}

async function performTransaction(amount) {
  if (transactionPending) return;
  transactionPending = true;
  transactionError.textContent = "";
  confirmTransaction.disabled = true;

  try {
    const result = await apiRequest("/api/transactions", {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({ action: currentAction, amount }),
    });
    const isWithdrawal =
      currentAction === "withdraw" || currentAction === "quick";
    currentClient = result.client;
    updateDashboard();
    closeModal();
    showToast(
      "تمت العملية بنجاح",
      `${isWithdrawal ? "تم سحب" : "تم إيداع"} ${formatMoney(amount)} د.أ`,
    );
    if (capabilities.adminTools) loadAdminSummary().catch(() => {});
  } catch (error) {
    transactionError.textContent = error.message;
  } finally {
    transactionPending = false;
    confirmTransaction.disabled = false;
  }
}

function updateSummary(summary = {}) {
  const totalClients = summary.totalClients || 0;
  const totalBalance = summary.totalBalance || 0;
  const lastUpdated = formatDate(summary.lastUpdatedAt, "لا يوجد");

  dashboardClientCount.textContent = totalClients;
  dashboardTotalBalance.textContent = formatMoney(totalBalance);
  dashboardLastUpdate.textContent = lastUpdated;
  adminTotalClients.textContent = totalClients;
  adminTotalBalance.textContent = formatMoney(totalBalance);
  adminLastUpdate.textContent = lastUpdated;
}

async function loadAdminSummary() {
  if (!capabilities.adminTools) return;
  const data = await apiRequest("/api/admin/clients?limit=1");
  updateSummary(data.summary);
}

function adminQueryString() {
  const params = new URLSearchParams();
  params.set("page", adminState.page);
  params.set("limit", adminState.limit);
  if (adminState.search) params.set("q", adminState.search);
  if (adminState.minBalance !== "") params.set("minBalance", adminState.minBalance);
  if (adminState.maxBalance !== "") params.set("maxBalance", adminState.maxBalance);
  return params.toString();
}

async function loadAdminClients() {
  if (!capabilities.adminTools) return;
  adminLoaded = true;
  adminError.textContent = "";
  adminClientsTable.innerHTML = `
    <tr>
      <td colspan="7">جاري تحميل العملاء...</td>
    </tr>
  `;

  const data = await apiRequest(`/api/admin/clients?${adminQueryString()}`);
  adminState.clients = data.clients || [];
  adminState.page = data.pagination?.page || 1;
  adminState.limit = data.pagination?.limit || adminState.limit;
  adminState.total = data.pagination?.total || 0;
  adminState.totalPages = data.pagination?.totalPages || 1;
  updateSummary(data.summary);
  renderAdminClients();
}

function renderAdminClients() {
  previousAdminPage.disabled = adminState.page <= 1;
  nextAdminPage.disabled = adminState.page >= adminState.totalPages;
  adminPaginationInfo.textContent =
    `صفحة ${adminState.page} من ${adminState.totalPages} - ${adminState.total} عميل`;

  if (!adminState.clients.length) {
    adminClientsTable.innerHTML = `
      <tr>
        <td colspan="7">لا توجد نتائج مطابقة.</td>
      </tr>
    `;
    renderClientDetails(null);
    return;
  }

  if (!adminState.clients.some((client) => client.accountNumber === adminState.selectedAccountNumber)) {
    adminState.selectedAccountNumber = adminState.clients[0].accountNumber;
  }

  adminClientsTable.innerHTML = adminState.clients
    .map((client) => {
      const selected = client.accountNumber === adminState.selectedAccountNumber ? "selected" : "";
      return `
        <tr class="${selected}" data-account-number="${escapeHtml(client.accountNumber)}">
          <td>${escapeHtml(client.accountNumber)}</td>
          <td>${escapeHtml(client.name)}</td>
          <td>${escapeHtml(client.phone)}</td>
          <td>${formatMoney(client.balance)} د.أ</td>
          <td>${formatDate(client.createdAt)}</td>
          <td><span class="status-badge">${client.status === "active" ? "نشط" : "محذوف"}</span></td>
          <td>
            <div class="table-actions">
              <button class="icon-action" data-action="select" data-account-number="${escapeHtml(client.accountNumber)}" type="button">عرض</button>
              <button class="icon-action" data-action="edit" data-account-number="${escapeHtml(client.accountNumber)}" type="button">تعديل</button>
              <button class="icon-action danger" data-action="delete" data-account-number="${escapeHtml(client.accountNumber)}" type="button">حذف</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  renderClientDetails(
    adminState.clients.find((client) => client.accountNumber === adminState.selectedAccountNumber),
  );
}

function renderClientDetails(client) {
  if (!client) {
    clientDetailsBody.innerHTML = "اختر عميلاً من الجدول لعرض التفاصيل.";
    return;
  }

  clientDetailsBody.innerHTML = `
    <dl class="details-list">
      <div><dt>Account Number</dt><dd>${escapeHtml(client.accountNumber)}</dd></div>
      <div><dt>Name</dt><dd>${escapeHtml(client.name)}</dd></div>
      <div><dt>Phone</dt><dd>${escapeHtml(client.phone)}</dd></div>
      <div><dt>Balance</dt><dd>${formatMoney(client.balance)} د.أ</dd></div>
      <div><dt>Created Date</dt><dd>${formatDate(client.createdAt)}</dd></div>
      <div><dt>Status</dt><dd>${client.status === "active" ? "نشط" : "محذوف"}</dd></div>
    </dl>
    <div class="modal-actions">
      <button class="secondary-button" data-detail-action="edit" type="button">تعديل العميل</button>
      <button class="danger-button" data-detail-action="delete" type="button">حذف العميل</button>
    </div>
  `;
}

function selectedAdminClient(accountNumber = adminState.selectedAccountNumber) {
  return adminState.clients.find((client) => client.accountNumber === accountNumber) || null;
}

function openClientModal(mode, client = null) {
  clientModalMode = mode;
  editingClient = client;
  clientForm.reset();
  clientFormError.textContent = "";
  saveClientButton.disabled = false;

  const isEdit = mode === "edit";
  clientModalTitle.textContent = isEdit ? "تعديل بيانات العميل" : "إضافة عميل جديد";
  clientModalDescription.textContent = isEdit
    ? "يمكن تعديل الاسم والهاتف والرصيد فقط. لا يتم تعديل PIN من هنا."
    : "أدخل بيانات العميل الآمنة. سيتم Hash للـ PIN قبل التخزين.";
  clientPinFields.classList.toggle("hidden", isEdit);
  clientAccountNumber.disabled = isEdit;

  clientAccountNumber.value = client?.accountNumber || "";
  clientFullName.value = client?.name || "";
  clientPhone.value = client?.phone || "";
  clientBalance.value = client?.balance ?? 0;

  clientModalBackdrop.classList.remove("hidden");
  setTimeout(() => (isEdit ? clientFullName : clientAccountNumber).focus(), 50);
}

function closeClientFormModal() {
  clientModalBackdrop.classList.add("hidden");
  editingClient = null;
  clientFormPending = false;
}

function validateClientForm() {
  const accountNumber = clientAccountNumber.value.trim();
  const pinCode = clientPin.value.trim();
  const confirmPinCode = clientConfirmPin.value.trim();
  const name = clientFullName.value.trim();
  const phone = clientPhone.value.trim();
  const balance = Number(clientBalance.value || 0);

  if (!/^\d{4,32}$/.test(accountNumber)) {
    throw new Error("رقم الحساب يجب أن يحتوي من 4 إلى 32 رقم.");
  }
  if (name.length < 2 || name.length > 160) {
    throw new Error("اسم العميل يجب أن يحتوي من 2 إلى 160 حرف.");
  }
  if (phone.length < 7 || phone.length > 32) {
    throw new Error("رقم الهاتف يجب أن يحتوي من 7 إلى 32 حرف.");
  }
  if (!Number.isSafeInteger(balance) || balance < 0) {
    throw new Error("الرصيد يجب أن يكون رقماً صحيحاً غير سالب.");
  }
  if (clientModalMode === "add") {
    if (!/^\d{4,12}$/.test(pinCode)) {
      throw new Error("PIN يجب أن يحتوي من 4 إلى 12 رقم.");
    }
    if (pinCode !== confirmPinCode) {
      throw new Error("PIN وتأكيده غير متطابقين.");
    }
  }

  return { accountNumber, pinCode, confirmPinCode, name, phone, balance };
}

function changedClientFields(formData) {
  if (!editingClient) return formData;

  const body = {};
  if (formData.name !== editingClient.name) body.name = formData.name;
  if (formData.phone !== editingClient.phone) body.phone = formData.phone;
  if (Number(formData.balance) !== Number(editingClient.balance)) body.balance = formData.balance;
  return body;
}

async function saveClientForm(event) {
  event.preventDefault();
  if (!capabilities.adminTools || clientFormPending) return;
  clientFormPending = true;
  clientFormError.textContent = "";
  saveClientButton.disabled = true;

  try {
    const formData = validateClientForm();
    if (clientModalMode === "add") {
      const result = await apiRequest("/api/admin/clients", {
        method: "POST",
        body: JSON.stringify(formData),
      });
      closeClientFormModal();
      showToast("تمت إضافة العميل", `تم إنشاء الحساب ${result.client.accountNumber}`);
      adminState.page = 1;
      adminState.search = result.client.accountNumber;
      adminSearch.value = result.client.accountNumber;
      await loadAdminClients();
    } else {
      const body = changedClientFields(formData);
      if (!Object.keys(body).length) {
        throw new Error("لم يتم تغيير أي بيانات.");
      }
      const result = await apiRequest(
        `/api/admin/clients/${encodeURIComponent(editingClient.accountNumber)}`,
        {
          method: "PATCH",
          body: JSON.stringify(body),
        },
      );
      closeClientFormModal();
      showToast("تم التحديث", `تم تحديث بيانات ${result.client.name}`);
      await loadAdminClients();
    }
  } catch (error) {
    clientFormError.textContent = error.message;
  } finally {
    clientFormPending = false;
    saveClientButton.disabled = false;
  }
}

function openDeleteModal(client) {
  if (!client) return;
  deleteTarget = client;
  deleteClientError.textContent = "";
  deleteModalText.textContent =
    `هل أنت متأكد من حذف العميل ${client.name} - ${client.accountNumber}؟`;
  deleteModalBackdrop.classList.remove("hidden");
}

function closeDeleteClientModal() {
  deleteModalBackdrop.classList.add("hidden");
  deleteTarget = null;
  deletePending = false;
}

async function deleteSelectedClient() {
  if (!deleteTarget || deletePending) return;
  deletePending = true;
  deleteClientError.textContent = "";
  confirmDeleteClient.disabled = true;

  try {
    await apiRequest(`/api/admin/clients/${encodeURIComponent(deleteTarget.accountNumber)}`, {
      method: "DELETE",
    });
    showToast("تم الحذف", `تم تعطيل حساب ${deleteTarget.accountNumber}`);
    closeDeleteClientModal();
    adminState.selectedAccountNumber = "";
    await loadAdminClients();
  } catch (error) {
    deleteClientError.textContent = error.message;
  } finally {
    deletePending = false;
    confirmDeleteClient.disabled = false;
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (loginPending) return;
  loginPending = true;
  loginError.textContent = "";
  const submitButton = loginForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;

  const accountNumber = document.querySelector("#accountNumber").value.trim();
  const pinCode = document.querySelector("#pinCode").value.trim();

  try {
    const result = await apiRequest("/api/login", {
      method: "POST",
      body: JSON.stringify({ accountNumber, pinCode }),
    });
    useSessionResult(result);
    renderRoute();
  } catch (error) {
    loginError.textContent = error.message;
  } finally {
    loginPending = false;
    submitButton.disabled = false;
  }
});

revealPin.addEventListener("click", () => {
  const pinInput = document.querySelector("#pinCode");
  pinInput.type = pinInput.type === "password" ? "text" : "password";
});

logoutButton.addEventListener("click", async () => {
  try {
    await apiRequest("/api/logout", { method: "POST" });
  } catch {
    // The local session still needs to be cleared if the server is unavailable.
  }
  clearSession();
  navigateTo("/", true);
});

document.querySelectorAll("[data-route]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    navigateTo(link.dataset.route);
  });
});

window.addEventListener("popstate", renderRoute);

openAdminPage.addEventListener("click", () => navigateTo(ADMIN_ROUTE));
refreshAdminClients.addEventListener("click", () => loadAdminClients().catch(showAdminError));
addClientButton.addEventListener("click", () => openClientModal("add"));

closeModalButton.addEventListener("click", closeModal);

modalBackdrop.addEventListener("click", (event) => {
  if (event.target === modalBackdrop) closeModal();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!modalBackdrop.classList.contains("hidden")) closeModal();
    if (!clientModalBackdrop.classList.contains("hidden")) closeClientFormModal();
    if (!deleteModalBackdrop.classList.contains("hidden")) closeDeleteClientModal();
  }
});

document.querySelectorAll(".operation-card").forEach((button) => {
  button.addEventListener("click", () => openModal(button.dataset.action));
});

quickAmounts.addEventListener("click", (event) => {
  const button = event.target.closest("[data-amount]");
  if (button) performTransaction(Number(button.dataset.amount));
});

transactionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  performTransaction(Number(transactionAmount.value));
});

adminFiltersForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  adminState.search = adminSearch.value.trim();
  adminState.minBalance = minBalanceFilter.value.trim();
  adminState.maxBalance = maxBalanceFilter.value.trim();
  adminState.limit = Number(adminPageSize.value || 10);
  adminState.page = 1;
  try {
    await loadAdminClients();
  } catch (error) {
    showAdminError(error);
  }
});

previousAdminPage.addEventListener("click", () => {
  if (adminState.page <= 1) return;
  adminState.page -= 1;
  loadAdminClients().catch(showAdminError);
});

nextAdminPage.addEventListener("click", () => {
  if (adminState.page >= adminState.totalPages) return;
  adminState.page += 1;
  loadAdminClients().catch(showAdminError);
});

adminClientsTable.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  const row = event.target.closest("[data-account-number]");
  const accountNumber = button?.dataset.accountNumber || row?.dataset.accountNumber;
  if (!accountNumber) return;

  adminState.selectedAccountNumber = accountNumber;
  const client = selectedAdminClient(accountNumber);
  renderAdminClients();

  if (button?.dataset.action === "edit") {
    openClientModal("edit", client);
  } else if (button?.dataset.action === "delete") {
    openDeleteModal(client);
  }
});

clientDetailsBody.addEventListener("click", (event) => {
  const button = event.target.closest("[data-detail-action]");
  if (!button) return;
  const client = selectedAdminClient();
  if (button.dataset.detailAction === "edit") openClientModal("edit", client);
  if (button.dataset.detailAction === "delete") openDeleteModal(client);
});

closeClientModal.addEventListener("click", closeClientFormModal);
cancelClientForm.addEventListener("click", closeClientFormModal);
clientModalBackdrop.addEventListener("click", (event) => {
  if (event.target === clientModalBackdrop) closeClientFormModal();
});
clientForm.addEventListener("submit", saveClientForm);

closeDeleteModal.addEventListener("click", closeDeleteClientModal);
cancelDeleteClient.addEventListener("click", closeDeleteClientModal);
deleteModalBackdrop.addEventListener("click", (event) => {
  if (event.target === deleteModalBackdrop) closeDeleteClientModal();
});
confirmDeleteClient.addEventListener("click", deleteSelectedClient);

async function restoreSession() {
  try {
    const result = await apiRequest("/api/me");
    useSessionResult(result);
    renderRoute();
  } catch {
    clearSession();
    showLogin();
  }
}

restoreSession();

apiRequest("/api/health").catch(() => {
  setConnectionStatus(false);
});

setInterval(async () => {
  if (!currentClient) return;

  try {
    const result = await apiRequest("/api/me");
    useSessionResult(result);
    if (currentRoute() === ADMIN_ROUTE) {
      updateNavigation(ADMIN_ROUTE);
    } else {
      updateDashboard();
    }
  } catch {
    clearSession();
    showLogin();
  }
}, 30000);
