import { Router } from 'express';
import {
    createAppointment,
    rescheduleAppointment,
    getAllAppointments,
    getAppointmentById,
    getAppointmentsByEmail,
    updateAppointment,
    deleteAppointment,
    getAvailableSlots
} from '../controllers/appointment.controller.js';

const router = Router();

router.post('/create', createAppointment);
router.post('/reschedule', rescheduleAppointment);
router.get('/getAll', getAllAppointments);
router.get('/getById', getAppointmentById);
router.get('/getByEmail', getAppointmentsByEmail);
router.put('/update', updateAppointment);
router.delete('/delete', deleteAppointment);
router.get('/availableSlots', getAvailableSlots);

export default router;