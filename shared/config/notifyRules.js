// ─────────────────────────────────────────────────────────────────────────
// ✅ SINGLE PLACE TO CONFIGURE NOTIFICATIONS
// To add a new module/route that should trigger a socket notification,
// just add one rule here — don't touch any controller.
//
// Each rule is checked by the autoNotify middleware (shared/middlewares/notify.js),
// which is mounted with a single line in EVERY service's index.js.
//
// Every rule now exposes:
//   - title(data, req)   → short, professional headline (shown bold in the UI)
//   - message(data, req) → one-line detail — WHAT changed and WHO did it
// This keeps notifications informative instead of generic labels like
// "Catalogue updated" with no context.
// ─────────────────────────────────────────────────────────────────────────

const P = (str) => new RegExp(str, 'i');

// ── Human-readable "who did it" — falls back gracefully if unavailable ────
const actor = (req) => {
    const email = req?.user?.email;
    if (!email) return null;
    return email.split('@')[0];
};

const by = (req) => {
    const name = actor(req);
    return name ? ` by ${name}` : '';
};

export const notifyRules = [
    // ── APPOINTMENTS (customer-service — public booking) ───────────────────
    {
        module: 'Appointments',
        method: 'POST',
        urlPattern: P('/api/customer/appointments/create'),
        event: 'appointment:created',
        title: () => 'New Appointment Booked',
        message: (data) =>
            data?.customerName
                ? `${data.customerName} booked a new appointment${data?.date ? ` for ${data.date}` : ''}${data?.storeName ? ` at ${data.storeName}` : ''}`
                : 'A new appointment has been booked',
    },
    {
        module: 'Appointments',
        method: 'PUT',
        urlPattern: P('/api/customer/appointments/update'),
        event: 'appointment:updated',
        title: () => 'Appointment Updated',
        message: (data) =>
            data?.customerName
                ? `Appointment details for ${data.customerName} were updated`
                : 'An appointment was updated',
    },
    {
        module: 'Appointments',
        method: 'DELETE',
        urlPattern: P('/api/customer/appointments/delete'),
        event: 'appointment:cancelled',
        title: () => 'Appointment Cancelled',
        message: (data) =>
            data?.customerName
                ? `The appointment with ${data.customerName} has been cancelled`
                : 'An appointment has been cancelled',
    },

    // ── STAFF APPOINTMENTS (manager-service) ────────────────────────────────
    {
        module: 'Appointments',
        method: 'PUT',
        urlPattern: P('/api/manager/staff-appointments/updateStatus'),
        event: 'appointment:status_updated',
        title: () => 'Appointment Status Updated',
        message: (data) =>
            data?.status
                ? `Status changed to "${data.status}"${data?.customerName ? ` for ${data.customerName}` : ''}`
                : 'An appointment status was updated',
    },

    // ── ROLES (manager-service — brand-level roles) ─────────────────────────
    {
        module: 'Roles',
        method: 'POST',
        urlPattern: P('/api/manager/roles/create'),
        event: 'role:created',
        title: () => 'New Role Created',
        message: (data, req) => `Role "${data?.name || 'Untitled'}" was created${by(req)}`,
    },
    {
        module: 'Roles',
        method: 'PUT',
        urlPattern: P('/api/manager/roles/update'),
        event: 'role:updated',
        title: () => 'Role Updated',
        message: (data, req) =>
            `Role "${data?.name || 'permissions'}" was updated${by(req)}`,
    },
    {
        module: 'Roles',
        method: 'DELETE',
        urlPattern: P('/api/manager/roles/delete'),
        event: 'role:deleted',
        title: () => 'Role Deleted',
        message: (data, req) => `Role "${data?.name || 'A role'}" was deleted${by(req)}`,
    },

    // ── ROLES (rbac-service — ENS / super_admin level) ──────────────────────
    {
        module: 'Roles',
        method: 'POST',
        urlPattern: P('/api/rbac/roles/create'),
        event: 'role:created',
        title: () => 'New Role Created',
        message: (data, req) => `Role "${data?.name || 'Untitled'}" was created${by(req)}`,
    },
    {
        module: 'Roles',
        method: 'PUT',
        urlPattern: P('/api/rbac/roles/update'),
        event: 'role:updated',
        title: () => 'Role Updated',
        message: (data, req) =>
            `Role "${data?.name || 'permissions'}" was updated${by(req)}`,
    },
    {
        module: 'Roles',
        method: 'DELETE',
        urlPattern: P('/api/rbac/roles/delete'),
        event: 'role:deleted',
        title: () => 'Role Deleted',
        message: (data, req) => `Role "${data?.name || 'A role'}" was deleted${by(req)}`,
    },

    // ── CATALOGUE (manager-service) ──────────────────────────────────────────
    {
        module: 'Catalogue',
        method: 'POST',
        urlPattern: P('/api/manager/catalogues/create'),
        event: 'catalogue:created',
        title: () => 'New Catalogue Created',
        message: (data, req) => `Catalogue "${data?.name || 'Untitled'}" was created${by(req)}`,
    },
    {
        module: 'Catalogue',
        method: 'PUT',
        urlPattern: P('/api/manager/catalogues/update'),
        event: 'catalogue:updated',
        title: () => 'Catalogue Updated',
        message: (data, req) =>
            `Catalogue "${data?.name || 'A catalogue'}" was updated${by(req)}`,
    },
    {
        module: 'Catalogue',
        method: 'DELETE',
        urlPattern: P('/api/manager/catalogues/delete'),
        event: 'catalogue:deleted',
        title: () => 'Catalogue Deleted',
        message: (data, req) =>
            `Catalogue "${data?.name || 'A catalogue'}" was deleted${by(req)}`,
    },
    {
        module: 'Catalogue',
        method: 'POST',
        urlPattern: P('/api/manager/catalogues/product/add'),
        event: 'catalogue:product_added',
        title: () => 'Product Added to Catalogue',
        message: (data, req) =>
            `A product was added to the catalogue${data?.catalogueName ? ` "${data.catalogueName}"` : ''}${by(req)}`,
    },
    {
        module: 'Catalogue',
        method: 'DELETE',
        urlPattern: P('/api/manager/catalogues/product/remove'),
        event: 'catalogue:product_removed',
        title: () => 'Product Removed from Catalogue',
        message: (data, req) =>
            `A product was removed from the catalogue${data?.catalogueName ? ` "${data.catalogueName}"` : ''}${by(req)}`,
    },

    // ── PRODUCT (catalogue-service — master product catalogue) ─────────────
    {
        module: 'Product',
        method: 'POST',
        urlPattern: P('^/api/catalogue/?$'),
        event: 'product:created',
        title: () => 'New Product Added',
        message: (data, req) => `Product "${data?.name || 'Untitled'}" was added${by(req)}`,
    },
    {
        module: 'Product',
        method: 'PUT',
        urlPattern: P('^/api/catalogue/?$'),
        event: 'product:updated',
        title: () => 'Product Updated',
        message: (data, req) => `Product "${data?.name || 'A product'}" was updated${by(req)}`,
    },
    {
        module: 'Product',
        method: 'DELETE',
        urlPattern: P('^/api/catalogue/?$'),
        event: 'product:deleted',
        title: () => 'Product Deleted',
        message: (data, req) => `Product "${data?.name || 'A product'}" was deleted${by(req)}`,
    },

    // ── STORE (integration-service) ─────────────────────────────────────────
    {
        module: 'Stores',
        method: 'POST',
        urlPattern: P('/api/integrations/stores/create'),
        event: 'store:created',
        title: () => 'New Store Added',
        message: (data, req) => `Store "${data?.name || 'Untitled'}" was added${by(req)}`,
    },
    {
        module: 'Stores',
        method: 'PUT',
        urlPattern: P('/api/integrations/stores/update'),
        event: 'store:updated',
        title: () => 'Store Updated',
        message: (data, req) => `Store "${data?.name || 'A store'}" was updated${by(req)}`,
    },

    // ── STAFF (auth-service & user-service) ────────────────────────────────
    {
        module: 'Staff',
        method: 'POST',
        urlPattern: P('/api/auth/register/staff'),
        event: 'staff:created',
        title: () => 'New Staff Member Created',
        message: (data, req) => {
            const staffName = data?.name || data?.email?.split('@')[0] || 'Staff Member';
            const staffEmail = data?.email || 'N/A';
            const staffPhone = data?.phone || 'N/A';
            return `New staff "${staffName}" created - Email: ${staffEmail}, Phone: ${staffPhone}${by(req)}`;
        },
    },
    {
        module: 'Staff',
        method: 'POST',
        urlPattern: P('/api/auth/register/admin'),
        event: 'staff:created',
        title: () => 'New Admin Created',
        message: (data, req) => {
            const adminName = data?.name || data?.email?.split('@')[0] || 'Admin';
            const adminEmail = data?.email || 'N/A';
            const adminPhone = data?.phone || 'N/A';
            return `New admin "${adminName}" created - Email: ${adminEmail}, Phone: ${adminPhone}${by(req)}`;
        },
    },
    {
        module: 'Staff',
        method: 'PUT',
        urlPattern: P('/api/users/update'),
        event: 'staff:updated',
        title: () => 'Staff Member Updated',
        message: (data, req) => `Staff member "${data?.name || 'A staff member'}" was updated${by(req)}`,
    },
    {
        module: 'Staff',
        method: 'DELETE',
        urlPattern: P('/api/users/delete'),
        event: 'staff:deleted',
        title: () => 'Staff Member Removed',
        message: (data, req) => `Staff member "${data?.name || 'A staff member'}" was deleted${by(req)}`,
    },
    {
        module: 'Staff',
        method: 'POST',
        urlPattern: P('/api/users/assign-role'),
        event: 'staff:role_assigned',
        title: () => 'Role Assigned to Staff',
        message: (data, req) => `Role "${data?.roleName || 'A role'}" was assigned to "${data?.staffName || 'staff member'}"${by(req)}`,
    },

    // ── ORDERS (customer-service) ──────────────────────────────────────────
    {
        module: 'Orders',
        method: 'POST',
        urlPattern: P('/api/customer/checkout/buyNow'),
        event: 'order:created',
        title: () => 'New Order Created',
        message: (data, req) => {
            const orderNum = data?.order_number || data?.orderNumber || 'N/A';
            const custName = data?.customer?.name || data?.customerName || 'Guest';
            const custPhone = data?.customer?.phone || data?.phone || 'N/A';
            const amount = data?.total_price || data?.totalPrice || '0';
            return `Order #${orderNum} created - ${custName} (${custPhone}) - Amount: ${amount}`;
        },
    },

    // ── PASSWORD RESET (auth-service) ──────────────────────────────────────
    {
        module: 'Authentication',
        method: 'POST',
        urlPattern: P('/api/auth/forgot-password'),
        event: 'auth:password_reset_requested',
        title: () => 'Password Reset Requested',
        message: (data, req) => `Password reset requested for "${data?.email || 'user'}"`,
    },
    {
        module: 'Authentication',
        method: 'POST',
        urlPattern: P('/api/auth/reset-password'),
        event: 'auth:password_reset_completed',
        title: () => 'Password Reset Completed',
        message: (data, req) => `Password was successfully reset for "${data?.email || 'user'}"`,
    },
    {
        module: 'Authentication',
        method: 'POST',
        urlPattern: P('/api/auth/change-password'),
        event: 'auth:password_changed',
        title: () => 'Password Changed',
        message: (data, req) => `Password was changed by user "${actor(req) || 'unknown'}"`,
    },

    // ── SETTINGS & APPEARANCE (master-service) ────────────────────────────
    {
        module: 'Settings',
        method: 'POST',
        urlPattern: P('/api/master/settings/create'),
        event: 'settings:created',
        title: () => 'Settings Configured',
        message: (data, req) => `Settings were created for "${data?.type || 'Appearance'}"${by(req)}`,
    },
    {
        module: 'Settings',
        method: 'PUT',
        urlPattern: P('/api/master/settings/update'),
        event: 'settings:updated',
        title: () => 'Settings Updated',
        message: (data, req) => `${data?.type || 'Appearance'} settings were updated${by(req)}`,
    },
];