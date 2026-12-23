import { getAuthUser, getSuperAdminBillingStatus, isFullAdmin } from '../_shared/auth';
import { getDefaultLiveHoursPolicy, getTeacherLiveHoursUsage } from '../_shared/liveUsage';

interface Env {
  DB: D1Database;
}

const BYTES_PER_GB = 1024 * 1024 * 1024;
const AVERAGE_VIDEO_GB_PER_LIVE_SESSION = 1.8;

// Subscriptions and add-ons (storage, live classes, recording, extra hours and
// so on) were removed. The only bill left is the super admin hosting bill,
// served by /api/system-billing.
const BILLING_CATALOG = {
  services: [] as Array<never>,
  addons: [] as Array<never>,
  costModel: {
    sfuPerVideoGb: 0.05,
    storagePerGb: 0.015,
    workerPerRequest: 0.0001,
  },
  profitGuards: {
    warningMargin: 0.5,
    dangerMargin: 0.4,
  },
  enforcementPipeline: [
    'Students, teachers and admins pay no subscription.',
    'Storage and live classes are included for everyone.',
    'The super admin hosting bill is paid to Ndovera Hosting.',
  ],
};

const toNumber = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const roundCurrency = (value: number) => Math.round(value * 100) / 100;

const safeFirst = async <T>(db: D1Database, query: string, binds: unknown[] = []): Promise<T | null> => {
  try {
    return (await db.prepare(query).bind(...binds).first<T>()) ?? null;
  } catch {
    return null;
  }
};

const safeAll = async <T>(db: D1Database, query: string, binds: unknown[] = []): Promise<T[]> => {
  try {
    const result = await db.prepare(query).bind(...binds).all<T>();
    return result.results ?? [];
  } catch {
    return [];
  }
};

const calculateEstimatedCosts = (videoGB: number, storageGB: number, workerRequests: number) => {
  const sfuCost = roundCurrency(videoGB * BILLING_CATALOG.costModel.sfuPerVideoGb);
  const storageCost = roundCurrency(storageGB * BILLING_CATALOG.costModel.storagePerGb);
  const workerCost = roundCurrency(workerRequests * BILLING_CATALOG.costModel.workerPerRequest);

  return {
    sfuCost,
    storageCost,
    workerCost,
    totalCost: roundCurrency(sfuCost + storageCost + workerCost),
  };
};

const calculateProfitSummary = (revenue: number, cost: number) => {
  const profit = roundCurrency(revenue - cost);
  const margin = revenue > 0 ? profit / revenue : 0;

  if (revenue <= 0) {
    return {
      profit,
      margin,
      status: 'warning',
      action: 'collect_revenue',
      label: 'Revenue required',
    };
  }

  if (margin < BILLING_CATALOG.profitGuards.dangerMargin) {
    return {
      profit,
      margin,
      status: 'danger',
      action: 'restrict_features',
      label: 'Restrict features',
    };
  }

  if (margin < BILLING_CATALOG.profitGuards.warningMargin) {
    return {
      profit,
      margin,
      status: 'warning',
      action: 'suggest_upgrade',
      label: 'Suggest upgrade',
    };
  }

  return {
    profit,
    margin,
    status: 'healthy',
    action: 'none',
    label: 'Healthy margin',
  };
};

async function buildTeacherMetrics(db: D1Database, teacher: { id: number; name: string; email: string; role: string; status?: string }) {
  const liveHours = await getTeacherLiveHoursUsage(db, teacher.id);

  const [courseStats, classStats, materialStats, liveSessionStats, revenueStats, platformRevenue, storageRevenue, liveClassRevenue, systemEvents] = await Promise.all([
    safeFirst<{ count: number }>(db, 'SELECT COUNT(*) as count FROM tutor_courses WHERE tutor_id = ?', [teacher.id]),
    safeFirst<{ count: number }>(db, 'SELECT COUNT(*) as count FROM private_classes WHERE tutor_id = ?', [teacher.id]),
    safeFirst<{ materialCount: number; storageBytes: number }>(
      db,
      'SELECT COUNT(*) as materialCount, COALESCE(SUM(file_size), 0) as storageBytes FROM course_materials WHERE tutor_id = ?',
      [teacher.id],
    ),
    safeFirst<{ count: number }>(db, 'SELECT COUNT(*) as count FROM live_sessions WHERE tutor_id = ?', [teacher.id]),
    safeFirst<{ platformRevenue: number; teacherPayout: number; grossRevenue: number }>(
      db,
      `SELECT
         COALESCE(SUM(platform_fee), 0) as platformRevenue,
         COALESCE(SUM(teacher_payout), 0) as teacherPayout,
         COALESCE(SUM(final_amount), 0) as grossRevenue
       FROM revenue_transactions
       WHERE teacher_id = ?`,
      [teacher.id],
    ),
    safeFirst<{ total: number }>(
      db,
      `SELECT COALESCE(SUM(p.amount), 0) as total
       FROM subscription_payments p
       JOIN subscriptions s ON s.id = p.subscriptionId
       WHERE s.userId = ?
         AND p.status = 'success'`,
      [teacher.id],
    ),
    safeFirst<{ total: number }>(
      db,
      `SELECT COALESCE(SUM(p.amount), 0) as total
       FROM live_class_subscription_payments p
       JOIN live_class_subscriptions s ON s.id = p.subscriptionId
       WHERE s.userId = ?
         AND p.status = 'success'
         AND p.serviceType = 'storage'
         AND s.serviceType = 'storage'`,
      [teacher.id],
    ),
    safeFirst<{ total: number }>(
      db,
      `SELECT COALESCE(SUM(p.amount), 0) as total
       FROM live_class_subscription_payments p
       JOIN live_class_subscriptions s ON s.id = p.subscriptionId
       WHERE s.userId = ?
         AND p.status = 'success'
         AND p.serviceType = 'live_class'
         AND s.serviceType = 'live_class'`,
      [teacher.id],
    ),
    safeAll<{ action: string; description: string; timestamp: string }>(
      db,
      `SELECT action, description, timestamp
       FROM audit_logs
       WHERE user_id = 0
         AND description LIKE ?
       ORDER BY timestamp DESC
       LIMIT 8`,
      [`%${teacher.email}%`],
    ),
  ]);

  const [earningsSummary, heldSummary] = await Promise.all([
    safeFirst<{ total_earned: number; total_withdrawn: number; available_balance: number }>(
      db,
      'SELECT total_earned, total_withdrawn, available_balance FROM teacher_earnings WHERE teacher_id = ?',
      [teacher.id],
    ),
    safeFirst<{ held_balance: number }>(
      db,
      'SELECT COALESCE(SUM(held_balance), 0) as held_balance FROM course_earnings WHERE teacher_id = ?',
      [teacher.id],
    ),
  ]);

  const coursesCount = toNumber(courseStats?.count);
  const classesCount = toNumber(classStats?.count);
  const materialsCount = toNumber(materialStats?.materialCount);
  const storageBytes = toNumber(materialStats?.storageBytes);
  const liveSessionsCount = toNumber(liveSessionStats?.count);
  const storageGB = roundCurrency(storageBytes / BYTES_PER_GB);
  const videoGB = roundCurrency(liveSessionsCount * AVERAGE_VIDEO_GB_PER_LIVE_SESSION);
  const workerRequests = Math.max(1, (coursesCount * 12) + (classesCount * 20) + (materialsCount * 8) + (liveSessionsCount * 40));
  const costs = calculateEstimatedCosts(videoGB, storageGB, workerRequests);

  const platformCourseRevenue = toNumber(revenueStats?.platformRevenue);
  const subscriptionRevenue = roundCurrency(
    toNumber(platformRevenue?.total) + toNumber(storageRevenue?.total) + toNumber(liveClassRevenue?.total),
  );
  const estimatedRevenue = roundCurrency(platformCourseRevenue + subscriptionRevenue);
  const profitability = calculateProfitSummary(estimatedRevenue, costs.totalCost);

  // Past add-on payments, kept for the teacher's records. Nothing is due any more.
  const paymentHistory = await safeAll<any>(
    db,
    `SELECT p.amount, p.status, p.transactionRef, p.paymentDate, p.createdAt, p.paymentGateway, s.planType, p.serviceType as subscriptionType
     FROM live_class_subscription_payments p
     JOIN live_class_subscriptions s ON s.id = p.subscriptionId
     WHERE s.userId = ?
     ORDER BY p.createdAt DESC
     LIMIT 12`,
    [teacher.id],
  );

  return {
    teacher,
    subscriptions: {},
    dueItems: [],
    dueCount: 0,
    dueAmount: 0,
    usage: {
      coursesCount,
      classesCount,
      materialsCount,
      liveSessionsCount,
      storageGB,
      videoGB,
      workerRequests,
    },
    liveHours,
    revenue: {
      platformCourseRevenue: roundCurrency(platformCourseRevenue),
      subscriptionRevenue,
      estimatedRevenue,
      teacherEarned: roundCurrency(toNumber(earningsSummary?.total_earned)),
      teacherWithdrawn: roundCurrency(toNumber(earningsSummary?.total_withdrawn)),
      availableBalance: roundCurrency(toNumber(earningsSummary?.available_balance)),
      heldBalance: roundCurrency(toNumber(heldSummary?.held_balance)),
    },
    costs,
    profitability,
    paymentHistory,
    systemEvents,
  };
}

async function buildStudentPaymentsSnapshot(db: D1Database) {
  const [totals, recent] = await Promise.all([
    safeFirst<{
      grossRevenue: number;
      platformRevenue: number;
      teacherPayout: number;
      transactionCount: number;
      paidStudents: number;
    }>(
      db,
      `SELECT
         COALESCE(SUM(final_amount), 0) as grossRevenue,
         COALESCE(SUM(platform_fee), 0) as platformRevenue,
         COALESCE(SUM(teacher_payout), 0) as teacherPayout,
         COUNT(*) as transactionCount,
         COUNT(DISTINCT student_id) as paidStudents
       FROM revenue_transactions`,
    ),
    safeAll<any>(
      db,
      `SELECT
         rt.id,
         rt.final_amount as amount,
         rt.platform_fee as platformFee,
         rt.teacher_payout as teacherPayout,
         rt.currency,
         rt.student_country as studentCountry,
         rt.course_id as courseSlug,
         COALESCE(tc.title, rt.course_id) as courseTitle,
         rt.created_at as createdAt,
         student.name as studentName,
         student.email as studentEmail,
         teacher.name as teacherName,
         teacher.email as teacherEmail
       FROM revenue_transactions rt
       LEFT JOIN users student ON student.id = rt.student_id
       LEFT JOIN users teacher ON teacher.id = rt.teacher_id
       LEFT JOIN tutor_courses tc ON tc.slug = rt.course_id
       ORDER BY rt.created_at DESC
       LIMIT 18`,
    ),
  ]);

  return {
    totals: {
      grossRevenue: roundCurrency(toNumber(totals?.grossRevenue)),
      platformRevenue: roundCurrency(toNumber(totals?.platformRevenue)),
      teacherPayout: roundCurrency(toNumber(totals?.teacherPayout)),
      transactionCount: toNumber(totals?.transactionCount),
      paidStudents: toNumber(totals?.paidStudents),
    },
    recent,
  };
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getAuthUser(request, env.DB);
  if (!user) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (user.role !== 'teacher' && !isFullAdmin(user)) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }

  const trackingSummary = {
    usageEvents: toNumber((await safeFirst<{ count: number }>(env.DB, 'SELECT COUNT(*) as count FROM usage_tracking'))?.count),
    costLogs: toNumber((await safeFirst<{ count: number }>(env.DB, 'SELECT COUNT(*) as count FROM cost_logs'))?.count),
    activeOverrides: toNumber((await safeFirst<{ count: number }>(env.DB, 'SELECT COUNT(*) as count FROM pricing_overrides WHERE active = 1'))?.count),
    activeAddons: toNumber((await safeFirst<{ count: number }>(env.DB, 'SELECT COUNT(*) as count FROM addons WHERE active = 1'))?.count),
  };

  const response: Record<string, unknown> = {
    viewer: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      canTrackEverything: user.role === 'super_admin',
    },
    catalog: BILLING_CATALOG,
    tracking: trackingSummary,
    superAdminBilling: await getSuperAdminBillingStatus(user, env.DB),
  };

  if (user.role === 'teacher') {
    response.teacher = await buildTeacherMetrics(env.DB, user);
    return Response.json(response);
  }

  const teachers = await safeAll<{ id: number; name: string; email: string; role: string; status?: string }>(
    env.DB,
    `SELECT id, name, email, role, status
     FROM users
     WHERE role = 'teacher'
     ORDER BY created_at DESC`,
  );

  const teacherMetrics = await Promise.all(teachers.map((teacher) => buildTeacherMetrics(env.DB, teacher)));
  const defaultLiveHoursPolicy = await getDefaultLiveHoursPolicy(env.DB);
  const systemEvents = await safeAll<{ action: string; description: string; timestamp: string }>(
    env.DB,
    `SELECT action, description, timestamp
     FROM audit_logs
     WHERE user_id = 0
     ORDER BY timestamp DESC
     LIMIT 20`,
  );
  const pricingOverrides = await safeAll<any>(env.DB, 'SELECT * FROM pricing_overrides WHERE active = 1 ORDER BY updated_at DESC LIMIT 20');
  const studentPayments = await buildStudentPaymentsSnapshot(env.DB);

  const totalEstimatedRevenue = roundCurrency(teacherMetrics.reduce((sum, item) => sum + toNumber(item.revenue.estimatedRevenue), 0));
  const totalEstimatedCost = roundCurrency(teacherMetrics.reduce((sum, item) => sum + toNumber(item.costs.totalCost), 0));
  const summaryProfit = calculateProfitSummary(totalEstimatedRevenue, totalEstimatedCost);

  response.system = {
    totals: {
      teachers: teacherMetrics.length,
      platformCourseRevenue: roundCurrency(teacherMetrics.reduce((sum, item) => sum + toNumber(item.revenue.platformCourseRevenue), 0)),
      subscriptionRevenue: roundCurrency(teacherMetrics.reduce((sum, item) => sum + toNumber(item.revenue.subscriptionRevenue), 0)),
      totalEstimatedRevenue,
      totalEstimatedCost,
      estimatedProfit: summaryProfit.profit,
      averageMargin: teacherMetrics.length
        ? roundCurrency(teacherMetrics.reduce((sum, item) => sum + toNumber(item.profitability.margin), 0) / teacherMetrics.length)
        : 0,
      dueAmount: roundCurrency(teacherMetrics.reduce((sum, item) => sum + toNumber(item.dueAmount), 0)),
      dueCount: teacherMetrics.reduce((sum, item) => sum + toNumber(item.dueCount), 0),
      healthyTeachers: teacherMetrics.filter((item) => item.profitability.status === 'healthy').length,
      warningTeachers: teacherMetrics.filter((item) => item.profitability.status === 'warning').length,
      dangerTeachers: teacherMetrics.filter((item) => item.profitability.status === 'danger').length,
    },
    liveHoursPolicy: defaultLiveHoursPolicy,
    teachers: teacherMetrics,
    pricingOverrides,
    systemEvents,
    studentPayments,
  };

  return Response.json(response);
};