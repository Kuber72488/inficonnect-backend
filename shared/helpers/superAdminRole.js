// Reserved role names that can only be created/updated by ENS users.
export function isSuperAdminRoleName(value) {
    if (typeof value !== 'string') return false;

    const normalized = value.toLowerCase().replace(/[\s_-]+/g, '');

    return /^(superadmins?|ens)$/.test(normalized);
}

// Guard to prevent non-ENS users from creating or modifying reserved roles.
export function superAdminRoleGuard(user, newName, existingName) {
    const userType = user?.userType?.toLowerCase();

    if (userType === 'ens') return null;

    if (
        isSuperAdminRoleName(newName) ||
        isSuperAdminRoleName(existingName)
    ) {
        return {
            error: 'Only ENS users can create or update reserved roles (ens, superadmin)',
            status: 403
        };
    }

    return null;
}
