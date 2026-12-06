import sequelize from '../config/database.js';
import User from './User.js';
import Module from './Module.js';
import UserType, { seedUserTypes } from './Usertype.js';
import Role from './Role.js';
import Permission from './Permission.js';
import UserRole from './UserRole.js';
import Integration from './integration.js';
import BrandSetting from './Brandsetting.js';
import Plan from './Plan.js';
import PlanOrder from './Planorder.js';
import PlanUsage from './Planusage.js';
import PlanBrandOverride from './Planbrandoverride.js';
import Product from './Product.js';
import ProductVariant from './ProductVariant.js';
import Customer from './Customer.js';
import Catalogue from './Catalogue.js';
import CatalogueProduct from './Catalogueproduct.js';
import CatalogueNote from './CatalogueNote.js';
import ContactForm from './Contactform.js';
import Store from './Store.js';
import StoreProduct from './StoreProduct.js';
import StoreUser from './StoreUser.js';
import CatalogueStore from './CatalogueStore.js';
import Appointment from './Appointment.js';
import StaffAvailability from './StaffAvailability.js';
import ReminderSetting from './ReminderSetting.js';
import ReminderLog from './ReminderLog.js';
import AppearanceTheme from './Appearancetheme.js';
import { AttributeCategory, Attribute, AttributeValue, CategoryAttribute } from './AttributeSystem.js';
import EnsMailSetting from './ensMailSetting.js';
import EmailTemplate from './EmailTemplate.js';
import Order from './Order.js';
import OrderItem from './OrderItem.js';
import OrderStatusHistory from './OrderStatusHistory.js';
import Cart from './Cart.js';
import CartItem from './CartItem.js';
import Wishlist from './Wishlist.js';
import WishlistItem from './WishlistItem.js';
import Campaign from './Campaign.js';
import MicrositeHit from './Micrositehit.js';
import CatalogueLinkView from './CatalogueLinkView.js';
import StoreUsageCounter from './Storeusagecounter.js';
import BillingTransaction from './Billingtransaction.js';
import SubscriptionLog from './SubscriptionLog.js';
import Notification from './Notification.js';
import EnsPdf from './Enspdf.js';
import EnsPdfBrandPush from './Enspdfbrandpush.js';
import NoteConfiguration from './NoteConfiguration.js';
import CampaignCatalogue from './CampaignCatalogue.js';
import CampaignStore from './CampaignStore.js';
import CampaignCustomer from './CampaignCustomer.js';
import MicrositeConfig from './MicrositeConfig.js';
import Coupon from './Coupon.js';
import CartQuote from './CartQuote.js';
import EnsCustomerSetting from './EnsCustomerSetting.js';

// Backward compatibility alias
const CatalogueItem = Catalogue;

export { connectDB } from '../config/database.js';

// ── Associations ──────────────────────────────────────────────────────────
User.belongsToMany(Role, { through: UserRole, foreignKey: 'userId', as: 'roles' });
Role.belongsToMany(User, { through: UserRole, foreignKey: 'roleId', as: 'users' });

UserRole.belongsTo(Role, { foreignKey: 'roleId', as: 'role' });
Role.hasMany(UserRole, { foreignKey: 'roleId', as: 'userRoles' });

UserRole.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasMany(UserRole, { foreignKey: 'userId', as: 'userRoles' });

Role.hasMany(Permission, { foreignKey: 'roleId', as: 'permissions', onDelete: 'CASCADE' });
Permission.belongsTo(Role, { foreignKey: 'roleId', as: 'role' });

Module.hasMany(Permission, { foreignKey: 'moduleId', as: 'permissions', onDelete: 'CASCADE' });
Permission.belongsTo(Module, { foreignKey: 'moduleId', as: 'module' });

Role.belongsTo(User, { foreignKey: 'brandId', as: 'brand' });
Role.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

// Order & Customer & Product Associations
Customer.hasMany(Order, { foreignKey: 'customerId', as: 'orders', onDelete: 'SET NULL' });
Order.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });

Order.hasMany(OrderItem, { foreignKey: 'orderId', as: 'line_items', onDelete: 'CASCADE' });
OrderItem.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

Product.hasMany(OrderItem, { foreignKey: 'productId', as: 'order_items' });
OrderItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

ProductVariant.hasMany(OrderItem, { foreignKey: 'variantId', as: 'order_items' });
OrderItem.belongsTo(ProductVariant, { foreignKey: 'variantId', as: 'variant' });

// Order ↔ Store (fulfilling store) — storeId already existed on Order, this
// association was just missing.
Store.hasMany(Order, { foreignKey: 'storeId', as: 'orders' });
Order.belongsTo(Store, { foreignKey: 'storeId', as: 'store' });

// Order ↔ Catalogue (shared-link the order was placed from)
Catalogue.hasMany(Order, { foreignKey: 'catalogueId', as: 'orders' });
Order.belongsTo(Catalogue, { foreignKey: 'catalogueId', as: 'catalogue' });

// Order ↔ OrderStatusHistory (status-change audit log)
Order.hasMany(OrderStatusHistory, { foreignKey: 'orderId', as: 'statusHistory', onDelete: 'CASCADE' });
OrderStatusHistory.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });
// OrderStatusHistory ↔ User (who changed the status)
OrderStatusHistory.belongsTo(User, { foreignKey: 'changedBy', as: 'changedByUser', required: false });

// ── Role ↔ UserType (type-label lookup) ───────────────────────────────────

Role.belongsTo(UserType, { foreignKey: 'type', targetKey: 'name', as: 'userTypeInfo', constraints: false });

Product.hasMany(ProductVariant, { foreignKey: 'productId', as: 'variants', onDelete: 'CASCADE' });
ProductVariant.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

// Store - Product Many-to-Many via StoreProduct
Store.belongsToMany(Product, { through: StoreProduct, foreignKey: 'storeId', as: 'products' });
Product.belongsToMany(Store, { through: StoreProduct, foreignKey: 'productId', as: 'stores' });

Store.hasMany(StoreProduct, { foreignKey: 'storeId', as: 'storeProducts' });
StoreProduct.belongsTo(Store, { foreignKey: 'storeId', as: 'store' });

Product.hasMany(StoreProduct, { foreignKey: 'productId', as: 'storeProducts' });
StoreProduct.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

ProductVariant.hasMany(StoreProduct, { foreignKey: 'variantId', as: 'storeProducts' });
StoreProduct.belongsTo(ProductVariant, { foreignKey: 'variantId', as: 'variant' });

// Customer ↔ Staff
Customer.belongsTo(User, { foreignKey: 'staffId', as: 'staff' });
User.hasMany(Customer, { foreignKey: 'staffId', as: 'customers' });

// Customer ↔ Creator User
Customer.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

// Customer ↔ Store
Customer.belongsTo(Store, { foreignKey: 'storeId', as: 'store' });
Store.hasMany(Customer, { foreignKey: 'storeId', as: 'customers', onDelete: 'SET NULL' });

//cart and checkout
Customer.hasOne(Cart, { foreignKey: 'customerId', as: 'cart', onDelete: 'CASCADE' });
Cart.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
Cart.hasMany(CartItem, { foreignKey: 'cartId', as: 'items', onDelete: 'CASCADE' });
CartItem.belongsTo(Cart, { foreignKey: 'cartId', as: 'cart' });
CartItem.belongsTo(ProductVariant, { foreignKey: 'variantId', as: 'variant' });
ProductVariant.hasMany(CartItem, { foreignKey: 'variantId', as: 'cartItems' });
Customer.hasOne(Wishlist, { foreignKey: 'customerId', as: 'wishlist', onDelete: 'CASCADE' });
Wishlist.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
Wishlist.hasMany(WishlistItem, { foreignKey: 'wishlistId', as: 'items', onDelete: 'CASCADE' });
WishlistItem.belongsTo(Wishlist, { foreignKey: 'wishlistId', as: 'wishlist' });
WishlistItem.belongsTo(ProductVariant, { foreignKey: 'variantId', as: 'variant' });
ProductVariant.hasMany(WishlistItem, { foreignKey: 'variantId', as: 'wishlistItems' });

// Store ↔ Creator User
Store.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
Store.belongsTo(User, { foreignKey: 'updatedBy', as: 'updater' });

// Catalogue ↔ Customer
Catalogue.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
Customer.hasMany(Catalogue, { foreignKey: 'customerId', as: 'catalogues' });

// Catalogue ↔ Customer — link-open view log (one row per open, not deduped)
Catalogue.hasMany(CatalogueLinkView, { foreignKey: 'catalogueId', as: 'linkViews', onDelete: 'CASCADE' });
CatalogueLinkView.belongsTo(Catalogue, { foreignKey: 'catalogueId', as: 'catalogue' });
Customer.hasMany(CatalogueLinkView, { foreignKey: 'customerId', as: 'catalogueLinkViews', onDelete: 'CASCADE' });
CatalogueLinkView.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });

// Catalogue ↔ Store
Catalogue.belongsTo(Store, { foreignKey: 'storeId', as: 'store' });
Store.hasMany(Catalogue, { foreignKey: 'storeId', as: 'catalogues', onDelete: 'SET NULL' });

// Catalogue ↔ Staff
Catalogue.belongsTo(User, { foreignKey: 'staffId', as: 'staff' });
Catalogue.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
Catalogue.belongsTo(User, { foreignKey: 'sharedBy', as: 'sharer' });
Catalogue.belongsTo(User, {
  foreignKey: 'updatedBy',
  as: 'updater'
});

// CatalogueProduct ↔ Catalogue
Catalogue.hasMany(CatalogueProduct, { foreignKey: 'catalogueId', as: 'products', onDelete: 'CASCADE' });
CatalogueProduct.belongsTo(Catalogue, { foreignKey: 'catalogueId', as: 'catalogue' });

// CatalogueProduct ↔ Product & Variant
CatalogueProduct.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
CatalogueProduct.belongsTo(ProductVariant, { foreignKey: 'variantId', as: 'variant' });

// Appointment ↔ Customer
Appointment.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
Customer.hasMany(Appointment, { foreignKey: 'customerId', as: 'appointments', onDelete: 'CASCADE' });


// Appointment ↔ Staff
Appointment.belongsTo(User, { foreignKey: 'staffId', as: 'staff' });

// Appointment ↔ Catalogue — 1 catalogue ke liye 1 hi active appointment allowed
Appointment.belongsTo(Catalogue, { foreignKey: 'catalogueId', as: 'catalogue' });
Catalogue.hasMany(Appointment, { foreignKey: 'catalogueId', as: 'appointments' });

ReminderSetting.belongsTo(Catalogue, { foreignKey: 'catalogueId', as: 'catalogue' });
ReminderLog.belongsTo(Catalogue, { foreignKey: 'catalogueId', as: 'catalogue' });
ReminderLog.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });

BrandSetting.belongsTo(User, { foreignKey: 'brandId', as: 'brand' });

AppearanceTheme.belongsTo(User, { foreignKey: 'brandId', as: 'brand' });

// ── Dynamic Attribute System (Clothing & Jewellery) ────────────────────────
// Category → self-reference (parent/sub-category, e.g. Necklaces → Necklace Set)
AttributeCategory.belongsTo(AttributeCategory, { foreignKey: 'parentId', as: 'parent' });
AttributeCategory.hasMany(AttributeCategory, { foreignKey: 'parentId', as: 'children' });

// Attribute → its selectable values
Attribute.hasMany(AttributeValue, { foreignKey: 'attributeId', as: 'values', onDelete: 'CASCADE' });
AttributeValue.belongsTo(Attribute, { foreignKey: 'attributeId', as: 'attribute' });

// Category ↔ Attribute (many-to-many via CategoryAttribute)
AttributeCategory.belongsToMany(Attribute, { through: CategoryAttribute, foreignKey: 'categoryId', otherKey: 'attributeId', as: 'attributes' });
Attribute.belongsToMany(AttributeCategory, { through: CategoryAttribute, foreignKey: 'attributeId', otherKey: 'categoryId', as: 'categories' });
AttributeCategory.hasMany(CategoryAttribute, { foreignKey: 'categoryId', as: 'attributeMappings', onDelete: 'CASCADE' });
CategoryAttribute.belongsTo(AttributeCategory, { foreignKey: 'categoryId', as: 'category' });
CategoryAttribute.belongsTo(Attribute, { foreignKey: 'attributeId', as: 'attribute' });

EnsMailSetting.belongsTo(User, { foreignKey: 'ensId', as: 'ens' });

// ── ENS PDFs → Brand pushes ─────────────────────────────────────────────
// Ek ens PDF (master template) ko ens jitne chahe utne brands ko push
// kar sakta hai — one-to-many via EnsPdfBrandPush junction.
EnsPdf.belongsTo(User, { foreignKey: 'ensId', as: 'ens' });
EnsPdf.hasMany(EnsPdfBrandPush, { foreignKey: 'ensPdfId', as: 'pushes', onDelete: 'CASCADE' });
EnsPdfBrandPush.belongsTo(EnsPdf, { foreignKey: 'ensPdfId', as: 'pdf' });
// constraints: false — audit/history row, must survive brand deletion, so no
// enforced DB-level FK (dropped explicitly by a migration; this stops a
// future sync() from re-creating it).
EnsPdfBrandPush.belongsTo(User, { foreignKey: 'brandId', as: 'brand', constraints: false });

// ── Sync ──────────────────────────────────────────────────────────────────
export const syncDB = async () => {
  if (process.env.NODE_ENV === 'development') {
    await sequelize.sync();
    console.log('[DB] Tables ready');
  }
  // ✅ default user types (ens, super_admin, admin, staff) idempotently seed ho jaye
  // taaki purana flow bina manual setup ke chalta rahe.
  await seedUserTypes();
};

// associations mein add karo
StaffAvailability.belongsTo(User, { foreignKey: 'staffId', as: 'staff' });
User.hasMany(StaffAvailability, { foreignKey: 'staffId', as: 'availabilities' });

// StoreUser Associations
Store.hasMany(StoreUser, { as: 'assignments', foreignKey: 'storeId', onDelete: 'CASCADE' });
StoreUser.belongsTo(Store, { foreignKey: 'storeId' });
User.hasMany(StoreUser, { foreignKey: 'userId', onDelete: 'CASCADE' });
StoreUser.belongsTo(User, { foreignKey: 'userId' });

// Catalogue ↔ Store Assignment (CatalogueStore)
Catalogue.hasMany(CatalogueStore, { foreignKey: 'catalogueId', as: 'assignedStores', onDelete: 'CASCADE' });
CatalogueStore.belongsTo(Catalogue, { foreignKey: 'catalogueId', as: 'catalogue' });
Store.hasMany(CatalogueStore, { foreignKey: 'storeId', as: 'assignedCatalogues', onDelete: 'CASCADE' });
CatalogueStore.belongsTo(Store, { foreignKey: 'storeId', as: 'store' });
CatalogueStore.belongsTo(User, { foreignKey: 'createdBy', as: 'assignedBy' });

// Plan ↔ PlanOrder ↔ PlanUsage Associations
Plan.hasMany(PlanOrder, { foreignKey: 'planId', as: 'orders' });
PlanOrder.belongsTo(Plan, { foreignKey: 'planId', as: 'plan' });

Plan.hasMany(PlanUsage, { foreignKey: 'planId', as: 'usages' });
PlanUsage.belongsTo(Plan, { foreignKey: 'planId', as: 'plan' });

PlanOrder.hasOne(PlanUsage, { foreignKey: 'planOrderId', as: 'usage' });
PlanUsage.belongsTo(PlanOrder, { foreignKey: 'planOrderId', as: 'order' });

Plan.hasMany(PlanBrandOverride, { foreignKey: 'planId', as: 'brandOverrides' });
PlanBrandOverride.belongsTo(Plan, { foreignKey: 'planId', as: 'plan' });
// Campaign Associations
Campaign.belongsTo(Catalogue, { foreignKey: 'catalogueId', as: 'catalogue' });
Catalogue.hasMany(Campaign, { foreignKey: 'catalogueId', as: 'campaigns' });
Campaign.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

// Campaign ↔ Catalogue (many-to-many via CampaignCatalogue)
Campaign.belongsToMany(Catalogue, { through: CampaignCatalogue, foreignKey: 'campaignId', otherKey: 'catalogueId', as: 'catalogues' });
Catalogue.belongsToMany(Campaign, { through: CampaignCatalogue, foreignKey: 'catalogueId', otherKey: 'campaignId', as: 'associatedCampaigns' });
Campaign.hasMany(CampaignCatalogue, { foreignKey: 'campaignId', as: 'campaignCatalogues' });
CampaignCatalogue.belongsTo(Catalogue, { foreignKey: 'catalogueId', as: 'catalogue' });
CampaignCatalogue.belongsTo(Campaign, { foreignKey: 'campaignId', as: 'campaign' });

// Campaign ↔ Store (many-to-many via CampaignStore)
Campaign.belongsToMany(Store, { through: CampaignStore, foreignKey: 'campaignId', otherKey: 'storeId', as: 'stores' });
Store.belongsToMany(Campaign, { through: CampaignStore, foreignKey: 'storeId', otherKey: 'campaignId', as: 'assignedCampaigns' });
Campaign.hasMany(CampaignStore, { foreignKey: 'campaignId', as: 'campaignStores' });
CampaignStore.belongsTo(Store, { foreignKey: 'storeId', as: 'store' });
CampaignStore.belongsTo(Campaign, { foreignKey: 'campaignId', as: 'campaign' });

// Campaign ↔ Customer (many-to-many via CampaignCustomer)
Campaign.hasMany(CampaignCustomer, { foreignKey: 'campaignId', as: 'campaignCustomers' });
CampaignCustomer.belongsTo(Campaign, { foreignKey: 'campaignId', as: 'campaign' });
CampaignCustomer.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
CampaignCustomer.belongsTo(Store, { foreignKey: 'storeId', as: 'store' });

Store.hasMany(MicrositeHit, { foreignKey: 'storeId', as: 'micrositeHits', onDelete: 'CASCADE' });
MicrositeHit.belongsTo(Store, { foreignKey: 'storeId', as: 'store' });
PlanUsage.hasMany(MicrositeHit, { foreignKey: 'planUsageId', as: 'micrositeHits' });
MicrositeHit.belongsTo(PlanUsage, { foreignKey: 'planUsageId', as: 'planUsage' });

Store.hasOne(StoreUsageCounter, { foreignKey: 'storeId', as: 'usageCounter', onDelete: 'CASCADE' });
StoreUsageCounter.belongsTo(Store, { foreignKey: 'storeId', as: 'store' });

// constraints: false — financial/audit history, must survive brand
// deletion, so no enforced DB-level FK (dropped explicitly by a migration;
// this stops a future sync() from re-creating it).
User.hasMany(BillingTransaction, { foreignKey: 'brandId', as: 'billingTransactions', constraints: false });
BillingTransaction.belongsTo(User, { foreignKey: 'brandId', as: 'brand', constraints: false });

// SubscriptionLog — no DB-level FK, must survive brand deletion (audit trail)
User.hasMany(SubscriptionLog, { foreignKey: 'brandId', as: 'subscriptionLogs', constraints: false });
SubscriptionLog.belongsTo(User, { foreignKey: 'brandId', as: 'brand', constraints: false });
SubscriptionLog.belongsTo(Plan, { foreignKey: 'planId', as: 'plan', constraints: false });

export {
  sequelize,
  User, Module, Role, Permission, UserRole, UserType,
  Integration, BrandSetting,
  Plan, PlanOrder, PlanUsage, PlanBrandOverride,
  Product, ProductVariant,
  Customer, Order, OrderItem, OrderStatusHistory, Catalogue, CatalogueItem, CatalogueProduct, CatalogueNote, CatalogueStore,
  ContactForm, Store, Appointment, StaffAvailability, StoreProduct, StoreUser, ReminderSetting,
  ReminderLog, AppearanceTheme, EnsMailSetting, EmailTemplate,
  AttributeCategory, Attribute, AttributeValue, CategoryAttribute,
  Cart, CartItem, Wishlist, WishlistItem, Campaign,
  MicrositeHit, CatalogueLinkView, StoreUsageCounter, BillingTransaction, SubscriptionLog,
  Notification,
  NoteConfiguration, CampaignCatalogue, CampaignStore, CampaignCustomer,
  EnsPdf, EnsPdfBrandPush, MicrositeConfig, Coupon, CartQuote,
  EnsCustomerSetting,
};

export { seedUserTypes } from './Usertype.js';