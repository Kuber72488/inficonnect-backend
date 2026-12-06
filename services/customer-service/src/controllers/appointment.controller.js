import { AppointmentService } from '../services/appointment.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

export const createAppointment = async (req, res) => {
    try {
        const result = await AppointmentService.create(req.body);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const rescheduleAppointment = async (req, res) => {
    try {
        const result = await AppointmentService.reschedule(req.body);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getAllAppointments = async (req, res) => {
    try {
        const result = await AppointmentService.getAll(req.query);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};
// GET /api/customer/appointments/availableSlots?email=&date=YYYY-MM-DD
// Customer ko us date ke bookable slots (jo admin ne Weekly Working Hours
// / date override mein set kiye hain) list karke deta hai, already booked
// slots minus karke.
export const getAvailableSlots = async (req, res) => {
    try {
        const result = await AppointmentService.getAvailableSlots(req.query);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getAppointmentById = async (req, res) => {
    try {
        const { id, token } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const data = await AppointmentService.getById(id, token);
        if (data?.error) return res.status(data.status).json(successMessage(data.status, data.error));
        if (!data) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getAppointmentsByEmail = async (req, res) => {
    try {
        const { email, token } = req.query;
        if (!email || !token) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await AppointmentService.getByEmail(email, token);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const updateAppointment = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await AppointmentService.update(id, req.body);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const deleteAppointment = async (req, res) => {
    try {
        const { id, email, token } = req.query;
        if (!id || !email || !token) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await AppointmentService.delete(id, email, token);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};