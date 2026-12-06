import { StaffAppointmentService } from '../services/staffAppointment.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

// GET /api/manager/staff-appointments/getAll
// Query: page, limit, date, status, customerId
export const getAllAppointments = async (req, res) => {
    try {
        const data = await StaffAppointmentService.getAllAppointments(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// GET /api/manager/staff-appointments/stats
export const getAppointmentStats = async (req, res) => {
    try {
        const data = await StaffAppointmentService.getAppointmentStats(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// PUT /api/manager/staff-appointments/updateStatus?id=
// Body: { status }
export const updateAppointmentStatus = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await StaffAppointmentService.updateAppointmentStatus(id, req.body, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// POST /api/manager/staff-appointments/availability/weekly
// Body: { dayOfWeek, isAvailable? }  — permanent WEEKLY OFF DAY toggle only
export const setWeeklySlot = async (req, res) => {
    try {
        const result = await StaffAppointmentService.setWeeklySlot(req.body, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// POST /api/manager/staff-appointments/availability/date-slot
// Body: { specificDate, startTime, endTime }  → ek particular date ke liye ek bookable slot add karo
// Body: { specificDate, isAvailable: false }  → sirf us EK date ko band karo
export const setDateSlot = async (req, res) => {
    try {
        const result = await StaffAppointmentService.setDateSlot(req.body, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// GET /api/manager/staff-appointments/availability/schedule
export const getMySchedule = async (req, res) => {
    try {
        const data = await StaffAppointmentService.getMySchedule(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// DELETE /api/manager/staff-appointments/availability/weekly?dayOfWeek=1
export const deleteWeeklySlot = async (req, res) => {
    try {
        const { dayOfWeek } = req.query;
        const result = await StaffAppointmentService.deleteWeeklySlot({ dayOfWeek }, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// DELETE /api/manager/staff-appointments/availability/date-slot?id=X
export const deleteDateSlot = async (req, res) => {
    try {
        const result = await StaffAppointmentService.deleteDateSlot(req.query, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};