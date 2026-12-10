import { Router } from 'express';
import authRoutes from './auth.routes.js';
import usersRoutes from './users.routes.js';
import shopsRoutes from './shops.routes.js';
import plansRoutes from './plans.routes.js';
import subscriptionsRoutes from './subscriptions.routes.js';
import paymentsRoutes from './payments.routes.js';
import licensesRoutes from './licenses.routes.js';
import devicesRoutes from './devices.routes.js';
import adminRoutes from './admin.routes.js';
import superAdminRoutes from './superAdmin.routes.js';

const v1Router = Router();

v1Router.use('/auth', authRoutes);
v1Router.use('/users', usersRoutes);
v1Router.use('/shops', shopsRoutes);
v1Router.use('/plans', plansRoutes);
v1Router.use('/subscriptions', subscriptionsRoutes);
v1Router.use('/payments', paymentsRoutes);
v1Router.use('/licenses', licensesRoutes);
v1Router.use('/devices', devicesRoutes);
v1Router.use('/admin', adminRoutes);
v1Router.use('/super-admin', superAdminRoutes);

export default v1Router;

