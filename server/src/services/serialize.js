const id = (v) => (v == null ? null : String(v._id || v));

function token(t, extra = {}) {
  return {
    id: String(t._id),
    tokenNumber: t.tokenNumber,
    sequenceNo: t.sequenceNo,
    status: t.status,
    serviceId: id(t.serviceId),
    counterId: id(t.counterId),
    userId: id(t.userId),
    requeued: !!t.requeued,
    createdAt: t.createdAt,
    calledAt: t.calledAt || null,
    startedAt: t.startedAt || null,
    completedAt: t.completedAt || null,
    skippedAt: t.skippedAt || null,
    ...extra,
  };
}

const service = (s, extra = {}) => ({
  id: String(s._id),
  name: s.name,
  code: s.code,
  avgServiceMins: s.avgServiceMins,
  isActive: s.isActive,
  ...extra,
});

const counter = (c, extra = {}) => ({
  id: String(c._id),
  name: c.name,
  serviceIds: (c.serviceIds || []).map(id),
  staffId: id(c.staffId),
  isOpen: c.isOpen,
  ...extra,
});

module.exports = { token, service, counter };
