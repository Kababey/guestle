import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Lock, MoreHorizontal, Trash2, UserCog, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Role, TeamMember, UserStatus } from '@shared/types';
import { useUser } from '@/components/layout/AppShell';
import { Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, LoadingBlock, PageHeader, Select } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { setTitle } from '@/lib/brand';
import { useI18n } from '@/lib/i18n';

export default function TeamPage() {
  const { t, relative } = useI18n();
  const me = useUser();
  const qc = useQueryClient();
  const [removing, setRemoving] = useState<TeamMember | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['team'], queryFn: () => api.get<TeamMember[]>('/admin/team'), refetchInterval: 20_000 });
  useEffect(() => setTitle(t('Team')), [t]);

  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; role?: Role; status?: UserStatus }) => api.patch(`/admin/team/${id}`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['team'] });
      qc.invalidateQueries({ queryKey: ['stats'] });
    },
    onError: err => toast.error(errorMessage(err)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/team/${id}`),
    onSuccess: () => {
      toast.success(t('Removed'));
      setRemoving(null);
      qc.invalidateQueries({ queryKey: ['team'] });
    },
    onError: err => toast.error(errorMessage(err)),
  });

  if (isLoading || !data) return <LoadingBlock />;
  const pending = data.filter(m => m.status === 'pending');
  const others = data.filter(m => m.status !== 'pending');
  const roleLabel: Record<Role, string> = { owner: t('Owner'), admin: t('Admin'), staff: t('Staff') };

  const canManage = (m: TeamMember) => !m.locked && m.id !== me.id && (me.role === 'owner' || m.role === 'staff');

  return (
    <>
      <PageHeader title={t('Team')} description={t('People who can sign in. Anyone can request access from the sign-in page; you decide who gets in.')} />

      {pending.length > 0 && (
        <Card className="mb-6 border-warning/40" padded={false}>
          <div className="flex items-center gap-2 px-5 pt-5 pb-3 sm:px-6">
            <h2 className="text-[15px] font-semibold">{t('Waiting for approval')}</h2>
            <Badge tone="warning">{pending.length}</Badge>
          </div>
          <ul className="divide-y divide-line border-t border-line">
            {pending.map(m => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5 sm:px-6">
                <Avatar name={m.name ?? m.email} src={m.avatarUrl} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{m.name ?? m.email}</p>
                  <p className="truncate text-[13px] text-subtle">
                    {m.email} · {relative(m.createdAt)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" icon={<X className="size-4" />} onClick={() => update.mutate({ id: m.id, status: 'rejected' })}>
                    {t('Decline')}
                  </Button>
                  <Button size="sm" icon={<Check className="size-4" />} onClick={() => update.mutate({ id: m.id, status: 'approved' })}>
                    {t('Approve')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card padded={false}>
        {others.length === 0 ? (
          <EmptyState icon={<UserCog className="size-6" />} title={t('No team members yet')} />
        ) : (
          <ul className="divide-y divide-line">
            {others.map(m => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5 sm:px-6">
                <Avatar name={m.name ?? m.email} src={m.avatarUrl} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 truncate font-medium">
                    {m.name ?? m.email}
                    {m.id === me.id && <span className="text-xs font-normal text-subtle">({t('you')})</span>}
                    {m.locked && <Lock className="size-3.5 text-subtle" aria-label={t('Set in OWNER_EMAILS')} />}
                  </p>
                  <p className="truncate text-[13px] text-subtle">
                    {m.email}
                    {m.lastSeenAt && ` · ${t('active {time}', { time: relative(m.lastSeenAt) })}`}
                  </p>
                </div>
                {m.status === 'rejected' ? (
                  <div className="flex items-center gap-2">
                    <Badge tone="danger">{t('Declined')}</Badge>
                    {canManage(m) && (
                      <Button variant="ghost" size="sm" onClick={() => update.mutate({ id: m.id, status: 'approved' })}>
                        {t('Approve')}
                      </Button>
                    )}
                  </div>
                ) : canManage(m) ? (
                  <Select value={m.role} onChange={e => update.mutate({ id: m.id, role: e.target.value as Role })} className="h-9 w-32" aria-label={t('Role')}>
                    <option value="staff">{roleLabel.staff}</option>
                    {me.role === 'owner' && <option value="admin">{roleLabel.admin}</option>}
                    {me.role === 'owner' && <option value="owner">{roleLabel.owner}</option>}
                  </Select>
                ) : (
                  <Badge tone={m.role === 'staff' ? 'neutral' : 'brand'}>{roleLabel[m.role]}</Badge>
                )}
                {canManage(m) && (
                  <div className="flex">
                    {m.status === 'approved' && (
                      <Button variant="ghost" size="sm" title={t('Revoke access')} onClick={() => update.mutate({ id: m.id, status: 'rejected' })}>
                        <MoreHorizontal className="size-4 sm:hidden" />
                        <span className="hidden sm:inline">{t('Revoke')}</span>
                      </Button>
                    )}
                    <button onClick={() => setRemoving(m)} className="rounded-lg p-2 text-subtle hover:bg-surface-2 hover:text-danger-strong" aria-label={t('Remove')}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mt-6 grid gap-3 text-sm text-muted sm:grid-cols-3">
        <RoleHelp title={roleLabel.staff} text={t('Scan tickets, search guests and resend tickets.')} />
        <RoleHelp title={roleLabel.admin} text={t('Everything staff can do, plus settings, emails, certificates, imports and approving staff.')} />
        <RoleHelp title={roleLabel.owner} text={t('Everything, including promoting admins. Emails in OWNER_EMAILS are always owners.')} />
      </div>

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => remove.mutate(removing!.id)}
        loading={remove.isPending}
        danger
        title={t('Remove {name}?', { name: removing?.name ?? removing?.email ?? '' })}
        description={t('They are signed out everywhere. They can request access again later.')}
        confirmLabel={t('Remove')}
        cancelLabel={t('Cancel')}
      />
    </>
  );
}

function RoleHelp({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3">
      <p className="font-medium text-fg">{title}</p>
      <p className="mt-0.5 text-[13px]">{text}</p>
    </div>
  );
}
