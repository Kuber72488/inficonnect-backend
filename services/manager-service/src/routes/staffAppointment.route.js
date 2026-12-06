import { Router } from 'express';
import { authenticate, authorize, requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
    getAllAppointments,
    getAppointmentStats,
    updateAppointmentStatus,
    setWeeklySlot,
    setDateSlot,
    getMySchedule,
    deleteWeeklySlot,
    deleteDateSlot,
} from '../controllers/staffAppointment.controller.js';

const router = Router();

// ── Appointments ──────────────────────────────────────────────────────────
// GET  /api/manager/staff-appointments/getAll?page=1&limit=10&date=&status=&customerId=
router.get('/getAll', authenticate, requirePermission('Appointments', 'canRead'), getAllAppointments);

// GET  /api/manager/staff-appointments/stats
router.get('/stats', authenticate, requirePermission('Appointments', 'canRead'), getAppointmentStats);

// PUT  /api/manager/staff-appointments/updateStatus?id=
router.put('/updateStatus', authenticate, requirePermission('Appointments', 'canUpdate'), updateAppointmentStatus);

// ── Availability ──────────────────────────────────────────────────────────
// WEEKLY OFF DAYS — permanent, recurring (all days including weekends)
// POST   /api/manager/staff-appointments/availability/weekly
// Body:  { dayOfWeek: 1, isAvailable: false }   → is weekday ko permanent off karo
// Body:  { dayOfWeek: 1, isAvailable: true }    → is weekday ko wapas normal karo
// Note: dayOfWeek 0=Sunday, 1=Monday, 2=Tuesday, 3=Wednesday, 4=Thursday, 5=Friday, 6=Saturday
router.post('/availability/weekly', authenticate, requirePermission('Appointments', 'canWrite'), setWeeklySlot);

// DATE-WISE SLOTS — particular calendar dates ke liye, non-recurring
// Automatically splits time range into individual 30-minute slots
// POST   /api/manager/staff-appointments/availability/date-slot
// Body:  { specificDate: "2026-07-13", startTime: "10:00", endTime: "11:00" }   → 30-min slots banao (10:00-10:30, 10:30-11:00)
// Body:  { specificDate: "2026-07-13", isAvailable: false }                     → sirf is date ko band karo
// Body:  { specificDate: "2026-07-13", startTime: "10:00", endTime: "11:00", override: true } → existing slots replace karo
// Multiple dates: specificDates: ["2026-07-13", "2026-07-15"]  ya  startDate + endDate (includes weekends)
// Rules: 10:00–17:00, aaj ke slot kam se kam 10 minute aage (IST), weekends allowed
router.post('/availability/date-slot', authenticate, requirePermission('Appointments', 'canWrite'), setDateSlot);

// GET    /api/manager/staff-appointments/availability/schedule
router.get('/availability/schedule', authenticate, requirePermission('Appointments', 'canRead'), getMySchedule);

// DELETE /api/manager/staff-appointments/availability/weekly?dayOfWeek=1
router.delete('/availability/weekly', authenticate, requirePermission('Appointments', 'canDelete'), deleteWeeklySlot);

// DELETE /api/manager/staff-appointments/availability/date-slot?id=X
router.delete('/availability/date-slot', authenticate, requirePermission('Appointments', 'canDelete'), deleteDateSlot);

export default router;