import { Types } from 'mongoose';
import {
  UserModel,
  ShopModel,
  SubscriptionModel,
  PlanModel,
  PaymentModel,
  LicenseModel,
  DeviceModel,
  EmailVerificationModel,
  AuditLogModel,
} from '../models/index.js';
import { HttpError } from '../middleware/errorHandler.js';
import { CacheKeys, cacheService, normalizeFilterKey } from './cacheService.js';

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseDateRangeDays(dateRange?: string): number {
  if (dateRange === '7d') return 7;
  if (dateRange === '90d') return 90;
  return 30;
}

export async function getAdminDashboardSummary(dateRange = '30d') {
  const days = parseDateRangeDays(dateRange);
  return cacheService.getOrSet(
    CacheKeys.dashboardSummary(dateRange),
    60,
    async () => {
      const now = new Date();
      const rangeStart = new Date(now.getTime() - days * 86400 * 1000);
      const next7Days = new Date(now.getTime() + 7 * 86400 * 1000);

      const [userAgg, subAgg, payAgg, recentVerified, recentAudit] = await Promise.all([
        UserModel.aggregate([
          { $match: { role: 'customer' } },
          {
            $facet: {
              totals: [
                {
                  $group: {
                    _id: null,
                    totalUsers: { $sum: 1 },
                    verifiedUsers: {
                      $sum: { $cond: [{ $eq: ['$verificationStatus', 'verified'] }, 1, 0] },
                    },
                    unverifiedUsers: {
                      $sum: { $cond: [{ $eq: ['$verificationStatus', 'unverified'] }, 1, 0] },
                    },
                    suspendedAccounts: {
                      $sum: { $cond: [{ $eq: ['$accountStatus', 'suspended'] }, 1, 0] },
                    },
                    deletedAccounts: {
                      $sum: { $cond: [{ $eq: ['$accountStatus', 'deleted'] }, 1, 0] },
                    },
                    newRegistrations: {
                      $sum: { $cond: [{ $gte: ['$createdAt', rangeStart] }, 1, 0] },
                    },
                  },
                },
              ],
              recentRegistrations: [
                { $sort: { createdAt: -1, _id: -1 } },
                { $limit: 6 },
                {
                  $project: {
                    id: { $toString: '$_id' },
                    name: 1,
                    email: 1,
                    accountStatus: 1,
                    verificationStatus: 1,
                    createdAt: 1,
                  },
                },
              ],
            },
          },
        ]),

        SubscriptionModel.aggregate([
          {
            $facet: {
              statusCounts: [
                {
                  $group: {
                    _id: '$status',
                    count: { $sum: 1 },
                  },
                },
              ],
              planDistribution: [
                {
                  $group: {
                    _id: { slug: '$planSlug', name: '$planName' },
                    totalCount: { $sum: 1 },
                    activeCount: {
                      $sum: { $cond: [{ $in: ['$status', ['active', 'trialing']] }, 1, 0] },
                    },
                  },
                },
                { $sort: { activeCount: -1, totalCount: -1 } },
              ],
              mrrCalc: [
                {
                  $match: {
                    status: 'active',
                    billingInterval: { $in: ['monthly', 'yearly'] },
                    amount: { $gt: 0 },
                  },
                },
                {
                  $group: {
                    _id: null,
                    mrr: {
                      $sum: {
                        $cond: [
                          { $eq: ['$billingInterval', 'yearly'] },
                          { $divide: ['$amount', 12] },
                          '$amount',
                        ],
                      },
                    },
                    activePaidCount: { $sum: 1 },
                  },
                },
              ],
              upcomingExpirations: [
                {
                  $match: {
                    billingInterval: { $ne: 'free' },
                    status: { $in: ['active', 'trialing', 'past_due'] },
                    currentPeriodEnd: { $gte: now, $lte: next7Days },
                  },
                },
                { $sort: { currentPeriodEnd: 1 } },
                { $limit: 10 },
                {
                  $lookup: {
                    from: 'users',
                    localField: 'userId',
                    foreignField: '_id',
                    as: 'user',
                  },
                },
                {
                  $lookup: {
                    from: 'shops',
                    localField: 'shopId',
                    foreignField: '_id',
                    as: 'shop',
                  },
                },
                {
                  $project: {
                    id: { $toString: '$_id' },
                    userId: { $toString: '$userId' },
                    planName: 1,
                    planSlug: 1,
                    status: 1,
                    currentPeriodEnd: 1,
                    customerName: { $ifNull: [{ $arrayElemAt: ['$user.name', 0] }, 'Unknown'] },
                    customerEmail: { $ifNull: [{ $arrayElemAt: ['$user.email', 0] }, ''] },
                    shopName: { $ifNull: [{ $arrayElemAt: ['$shop.name', 0] }, ''] },
                  },
                },
              ],
              recentExpiries: [
                { $match: { status: 'expired' } },
                { $sort: { currentPeriodEnd: -1 } },
                { $limit: 5 },
                {
                  $lookup: {
                    from: 'users',
                    localField: 'userId',
                    foreignField: '_id',
                    as: 'user',
                  },
                },
                {
                  $project: {
                    id: { $toString: '$_id' },
                    planName: 1,
                    currentPeriodEnd: 1,
                    customerEmail: { $ifNull: [{ $arrayElemAt: ['$user.email', 0] }, ''] },
                  },
                },
              ],
            },
          },
        ]),

        PaymentModel.aggregate([
          {
            $facet: {
              revenue: [
                { $match: { status: { $in: ['successful', 'approved'] } } },
                { $group: { _id: null, totalRevenue: { $sum: '$amount' }, paidCount: { $sum: 1 } } },
              ],
              pendingCount: [
                { $match: { status: { $in: ['submitted', 'under_review'] } } },
                { $count: 'count' },
              ],
              recentSuccessful: [
                { $match: { status: { $in: ['successful', 'approved'] } } },
                { $sort: { createdAt: -1 } },
                { $limit: 6 },
                {
                  $lookup: {
                    from: 'users',
                    localField: 'userId',
                    foreignField: '_id',
                    as: 'user',
                  },
                },
                {
                  $project: {
                    id: { $toString: '$_id' },
                    amount: 1,
                    currency: 1,
                    planName: 1,
                    method: 1,
                    receiptNumber: 1,
                    status: 1,
                    createdAt: 1,
                    customerName: { $ifNull: [{ $arrayElemAt: ['$user.name', 0] }, 'Customer'] },
                    customerEmail: { $ifNull: [{ $arrayElemAt: ['$user.email', 0] }, ''] },
                  },
                },
              ],
              recentFailed: [
                { $match: { status: { $in: ['failed', 'rejected'] } } },
                { $sort: { createdAt: -1 } },
                { $limit: 5 },
                {
                  $lookup: {
                    from: 'users',
                    localField: 'userId',
                    foreignField: '_id',
                    as: 'user',
                  },
                },
                {
                  $project: {
                    id: { $toString: '$_id' },
                    amount: 1,
                    planName: 1,
                    status: 1,
                    rejectionReason: 1,
                    createdAt: 1,
                    customerEmail: { $ifNull: [{ $arrayElemAt: ['$user.email', 0] }, ''] },
                  },
                },
              ],
            },
          },
        ]),

        UserModel.find({ role: 'customer', verificationStatus: 'verified', verifiedAt: { $ne: null } })
          .sort({ verifiedAt: -1 })
          .limit(5)
          .select('name email verifiedAt')
          .lean(),

        AuditLogModel.find({})
          .sort({ createdAt: -1 })
          .limit(8)
          .select('action actorEmail actorRole targetType targetLabel details createdAt')
          .lean(),
      ]);

      const uTotals = userAgg[0]?.totals?.[0] || {};
      const statusMap: Record<string, number> = {};
      for (const s of subAgg[0]?.statusCounts || []) {
        statusMap[s._id] = s.count;
      }

      const activeSubs = statusMap['active'] || 0;
      const trialSubs = statusMap['trialing'] || 0;
      const expiredSubs = statusMap['expired'] || 0;
      const cancelledSubs = statusMap['cancelled'] || 0;
      const pastDueSubs = statusMap['past_due'] || 0;
      const suspendedSubs = statusMap['suspended'] || 0;
      const totalUsers = uTotals.totalUsers || 0;

      const mrrRaw = subAgg[0]?.mrrCalc?.[0]?.mrr || 0;
      const mrr = Math.round(mrrRaw * 100) / 100;
      const activePaidCount = subAgg[0]?.mrrCalc?.[0]?.activePaidCount || 0;
      const totalRevenue = payAgg[0]?.revenue?.[0]?.totalRevenue || 0;
      const pendingPayments = payAgg[0]?.pendingCount?.[0]?.count || 0;

      return {
        dateRange,
        metrics: {
          totalUsers,
          totalCustomers: totalUsers,
          verifiedUsers: uTotals.verifiedUsers || 0,
          unverifiedUsers: uTotals.unverifiedUsers || 0,
          suspendedAccounts: uTotals.suspendedAccounts || 0,
          deletedAccounts: uTotals.deletedAccounts || 0,
          newRegistrations: uTotals.newRegistrations || 0,
          activeSubscriptions: activeSubs,
          activeSubs,
          trialUsers: trialSubs,
          trialSubs,
          expiredSubscriptions: expiredSubs,
          expiredSubs,
          cancelledSubscriptions: cancelledSubs,
          cancelledSubs,
          pastDueSubs,
          suspendedSubscriptions: suspendedSubs,
          pendingPayments,
          mrr,
          totalRevenue,
          conversionRate: totalUsers > 0 ? `${Math.round((activePaidCount / totalUsers) * 100)}%` : '0%',
        },
        planDistribution: (subAgg[0]?.planDistribution || []).map((item: any) => ({
          planSlug: item._id.slug,
          planName: item._id.name,
          totalCount: item.totalCount,
          activeCount: item.activeCount,
        })),
        upcomingExpirations: subAgg[0]?.upcomingExpirations || [],
        recentActivity: {
          registrations: userAgg[0]?.recentRegistrations || [],
          verifications: recentVerified.map((v: any) => ({
            id: v._id.toString(),
            name: v.name,
            email: v.email,
            verifiedAt: v.verifiedAt,
          })),
          purchases: payAgg[0]?.recentSuccessful || [],
          expirations: subAgg[0]?.recentExpiries || [],
          failedPayments: payAgg[0]?.recentFailed || [],
          adminActions: recentAudit.map((a: any) => ({
            id: a._id.toString(),
            action: a.action,
            actorEmail: a.actorEmail,
            actorRole: a.actorRole,
            targetType: a.targetType,
            targetLabel: a.targetLabel,
            createdAt: a.createdAt,
          })),
        },
      };
    },
    ['dashboard']
  );
}

export async function getRegistrationTrends(dateRange = '30d') {
  const days = parseDateRangeDays(dateRange);
  return cacheService.getOrSet(
    CacheKeys.dashboardRegistrationTrends(dateRange),
    120,
    async () => {
      const start = new Date(Date.now() - days * 86400 * 1000);
      const rows = await UserModel.aggregate([
        { $match: { role: 'customer', createdAt: { $gte: start } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } },
            registrations: { $sum: 1 },
            verified: {
              $sum: { $cond: [{ $eq: ['$verificationStatus', 'verified'] }, 1, 0] },
            },
          },
        },
        { $sort: { _id: 1 } },
      ]);
      return {
        dateRange,
        series: rows.map((r: any) => ({
          date: r._id,
          registrations: r.registrations,
          verified: r.verified,
        })),
      };
    },
    ['dashboard']
  );
}

export async function getSubscriptionTrends(dateRange = '30d') {
  const days = parseDateRangeDays(dateRange);
  return cacheService.getOrSet(
    CacheKeys.dashboardSubscriptionTrends(dateRange),
    120,
    async () => {
      const start = new Date(Date.now() - days * 86400 * 1000);
      const [subSeries, paymentSeries, activeVsExpired] = await Promise.all([
        SubscriptionModel.aggregate([
          { $match: { createdAt: { $gte: start } } },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } },
              total: { $sum: 1 },
              paid: {
                $sum: { $cond: [{ $in: ['$billingInterval', ['monthly', 'yearly']] }, 1, 0] },
              },
            },
          },
          { $sort: { _id: 1 } },
        ]),
        PaymentModel.aggregate([
          { $match: { createdAt: { $gte: start } } },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } },
              successfulAmount: {
                $sum: {
                  $cond: [{ $in: ['$status', ['successful', 'approved']] }, '$amount', 0],
                },
              },
              successfulCount: {
                $sum: {
                  $cond: [{ $in: ['$status', ['successful', 'approved']] }, 1, 0],
                },
              },
              failedCount: {
                $sum: {
                  $cond: [{ $in: ['$status', ['failed', 'rejected']] }, 1, 0],
                },
              },
            },
          },
          { $sort: { _id: 1 } },
        ]),
        SubscriptionModel.aggregate([
          {
            $group: {
              _id: '$status',
              count: { $sum: 1 },
            },
          },
        ]),
      ]);

      return {
        dateRange,
        subscriptionGrowth: subSeries.map((r: any) => ({
          date: r._id,
          total: r.total,
          paid: r.paid,
        })),
        paymentTrends: paymentSeries.map((r: any) => ({
          date: r._id,
          successfulAmount: r.successfulAmount,
          successfulCount: r.successfulCount,
          failedCount: r.failedCount,
        })),
        activeVsExpired: activeVsExpired.map((r: any) => ({
          status: r._id,
          count: r.count,
        })),
      };
    },
    ['dashboard']
  );
}

export interface AdminUserQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  verificationStatus?: string;
  accountStatus?: string;
  subscriptionStatus?: string;
  planId?: string;
  registeredFrom?: string;
  registeredTo?: string;
  expiryFrom?: string;
  expiryTo?: string;
}

export async function listAdminUsersPaginated(params: AdminUserQueryParams) {
  const allowedLimits = [10, 25, 50, 100];
  const rawLimit = Number(params.limit || 25);
  const limit = allowedLimits.includes(rawLimit) ? rawLimit : Math.min(Math.max(rawLimit, 1), 100);
  const page = Math.max(1, Number(params.page || 1));

  const filterKey = normalizeFilterKey(params as unknown as Record<string, unknown>);
  return cacheService.getOrSet(
    CacheKeys.usersList(filterKey, page, limit),
    60,
    async () => {
      const userMatch: Record<string, unknown> = { role: 'customer' };

      if (params.verificationStatus === 'verified' || params.verificationStatus === 'unverified') {
        userMatch.verificationStatus = params.verificationStatus;
      }
      if (
        params.accountStatus &&
        ['active', 'suspended', 'pending', 'deleted'].includes(params.accountStatus)
      ) {
        userMatch.accountStatus = params.accountStatus;
      }

      if (params.registeredFrom || params.registeredTo) {
        const createdFilter: Record<string, Date> = {};
        if (params.registeredFrom) {
          const d = new Date(params.registeredFrom);
          if (!Number.isNaN(d.getTime())) createdFilter.$gte = d;
        }
        if (params.registeredTo) {
          const d = new Date(params.registeredTo);
          if (!Number.isNaN(d.getTime())) {
            d.setUTCHours(23, 59, 59, 999);
            createdFilter.$lte = d;
          }
        }
        if (Object.keys(createdFilter).length > 0) {
          userMatch.createdAt = createdFilter;
        }
      }

      const pipeline: any[] = [
        { $match: userMatch },
        {
          $lookup: {
            from: 'subscriptions',
            let: { uid: '$_id' },
            pipeline: [
              { $match: { $expr: { $eq: ['$userId', '$$uid'] } } },
              { $sort: { updatedAt: -1, _id: -1 } },
              { $limit: 1 },
            ],
            as: 'latestSub',
          },
        },
        {
          $lookup: {
            from: 'shops',
            localField: '_id',
            foreignField: 'ownerId',
            as: 'shops',
          },
        },
        {
          $addFields: {
            primarySub: { $arrayElemAt: ['$latestSub', 0] },
            shopCount: { $size: '$shops' },
            primaryShopName: { $ifNull: [{ $arrayElemAt: ['$shops.name', 0] }, ''] },
          },
        },
      ];

      // Search across indexed fields (email, name, userId) OR primary subscription status
      const searchTrimmed = params.search?.trim() || '';
      if (searchTrimmed) {
        const safeRegex = new RegExp(escapeRegex(searchTrimmed), 'i');
        const orClauses: Record<string, unknown>[] = [
          { email: safeRegex },
          { name: safeRegex },
          { 'primarySub.status': safeRegex },
          { 'primarySub.planName': safeRegex },
        ];
        if (Types.ObjectId.isValid(searchTrimmed)) {
          orClauses.push({ _id: new Types.ObjectId(searchTrimmed) });
        }
        pipeline.push({ $match: { $or: orClauses } });
      }

      if (params.subscriptionStatus) {
        pipeline.push({ $match: { 'primarySub.status': params.subscriptionStatus } });
      }

      if (params.planId) {
        if (Types.ObjectId.isValid(params.planId)) {
          pipeline.push({ $match: { 'primarySub.planId': new Types.ObjectId(params.planId) } });
        } else {
          pipeline.push({ $match: { 'primarySub.planSlug': params.planId.toLowerCase() } });
        }
      }

      if (params.expiryFrom || params.expiryTo) {
        const expFilter: Record<string, Date> = {};
        if (params.expiryFrom) {
          const d = new Date(params.expiryFrom);
          if (!Number.isNaN(d.getTime())) expFilter.$gte = d;
        }
        if (params.expiryTo) {
          const d = new Date(params.expiryTo);
          if (!Number.isNaN(d.getTime())) {
            d.setUTCHours(23, 59, 59, 999);
            expFilter.$lte = d;
          }
        }
        if (Object.keys(expFilter).length > 0) {
          pipeline.push({ $match: { 'primarySub.currentPeriodEnd': expFilter } });
        }
      }

      pipeline.push(
        { $sort: { createdAt: -1, _id: -1 } },
        {
          $facet: {
            metadata: [{ $count: 'total' }],
            items: [
              { $skip: (page - 1) * limit },
              { $limit: limit },
              {
                $project: {
                  id: { $toString: '$_id' },
                  name: 1,
                  email: 1,
                  phone: 1,
                  accountStatus: 1,
                  status: '$accountStatus',
                  verificationStatus: 1,
                  isEmailVerified: { $eq: ['$verificationStatus', 'verified'] },
                  verifiedAt: 1,
                  lastLoginAt: 1,
                  createdAt: 1,
                  shopCount: 1,
                  businessName: '$primaryShopName',
                  currentPlanId: { $toString: '$primarySub.planId' },
                  currentPlanSlug: '$primarySub.planSlug',
                  currentPlanName: { $ifNull: ['$primarySub.planName', 'Free Plan'] },
                  subscriptionId: { $toString: '$primarySub._id' },
                  subscriptionStatus: { $ifNull: ['$primarySub.status', 'none'] },
                  subscriptionExpiry: '$primarySub.currentPeriodEnd',
                },
              },
            ],
          },
        }
      );

      const agg = await UserModel.aggregate(pipeline);
      const total = agg[0]?.metadata?.[0]?.total || 0;
      const items = agg[0]?.items || [];

      return {
        users: items,
        customers: items,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      };
    },
    ['users']
  );
}

export async function getAdminUserDetail(userId: string) {
  if (!Types.ObjectId.isValid(userId)) {
    throw new HttpError(400, 'Invalid user ID format', 'INVALID_ID');
  }

  return cacheService.getOrSet(
    CacheKeys.userDetail(userId),
    60,
    async () => {
      const uid = new Types.ObjectId(userId);
      const user = await UserModel.findById(uid).select('-passwordHash').lean();
      if (!user) throw new HttpError(404, 'User not found', 'USER_NOT_FOUND');

      const [shops, subscriptions, payments, licenses, devices, verifications] = await Promise.all([
        ShopModel.find({ ownerId: uid }).sort({ createdAt: -1 }).lean(),
        SubscriptionModel.find({ userId: uid }).sort({ updatedAt: -1 }).lean(),
        PaymentModel.find({ userId: uid }).sort({ createdAt: -1 }).limit(50).lean(),
        LicenseModel.find({ userId: uid }).sort({ updatedAt: -1 }).lean(),
        DeviceModel.find({ userId: uid }).sort({ lastSeenAt: -1 }).lean(),
        EmailVerificationModel.find({ userId: uid })
          .select('-otpHash')
          .sort({ createdAt: -1 })
          .limit(15)
          .lean(),
      ]);

      return {
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          accountStatus: user.accountStatus,
          status: user.accountStatus,
          verificationStatus: user.verificationStatus,
          isEmailVerified: user.verificationStatus === 'verified',
          verifiedAt: user.verifiedAt,
          lastLoginAt: user.lastLoginAt,
          deletedAt: user.deletedAt || null,
          adminNotes: user.adminNotes,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
        },
        shops: shops.map((s: any) => ({ ...s, id: s._id.toString() })),
        subscriptions: subscriptions.map((sub: any) => ({
          ...sub,
          id: sub._id.toString(),
          version: sub.__v ?? 0,
        })),
        primarySubscription: subscriptions[0]
          ? { ...subscriptions[0], id: subscriptions[0]._id.toString(), version: subscriptions[0].__v ?? 0 }
          : null,
        payments: payments.map((p: any) => ({ ...p, id: p._id.toString() })),
        licenses: licenses.map((l: any) => ({ ...l, id: l._id.toString() })),
        devices: devices.map((d: any) => ({ ...d, id: d._id.toString() })),
        verifications: verifications.map((v: any) => ({ ...v, id: v._id.toString() })),
      };
    },
    ['users', `user:${userId}`]
  );
}

export async function listPlansWithSubscriberCounts() {
  return cacheService.getOrSet(
    CacheKeys.plansList('admin-enriched'),
    180,
    async () => {
      const [plans, counts] = await Promise.all([
        PlanModel.find({ isArchived: false }).sort({ displayOrder: 1 }).lean(),
        SubscriptionModel.aggregate([
          {
            $group: {
              _id: '$planId',
              totalSubscribers: { $sum: 1 },
              activeSubscribers: {
                $sum: { $cond: [{ $in: ['$status', ['active', 'trialing']] }, 1, 0] },
              },
            },
          },
        ]),
      ]);

      const countMap = new Map<string, { totalSubscribers: number; activeSubscribers: number }>();
      for (const c of counts) {
        countMap.set(String(c._id), {
          totalSubscribers: c.totalSubscribers,
          activeSubscribers: c.activeSubscribers,
        });
      }

      return plans.map((p: any) => {
        const stats = countMap.get(p._id.toString()) || {
          totalSubscribers: 0,
          activeSubscribers: 0,
        };
        return {
          ...p,
          id: p._id.toString(),
          subscriberCount: stats.totalSubscribers,
          activeSubscriberCount: stats.activeSubscribers,
        };
      });
    },
    ['plans']
  );
}

