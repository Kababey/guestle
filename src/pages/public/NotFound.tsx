import { ButtonLink, Card } from '@/components/ui';
import { useT } from '@/lib/i18n';

export function NotFound({ title, description }: { title?: string; description?: string }) {
  const t = useT();
  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-sm text-center">
        <p className="font-mono text-sm text-subtle">404</p>
        <h1 className="mt-2 text-lg font-semibold">{title ?? t('Page not found')}</h1>
        <p className="mt-1 text-sm text-muted">{description ?? t("The link may be wrong, or the page doesn't exist anymore.")}</p>
        <ButtonLink to="/" variant="secondary" className="mt-6 w-full">
          {t('Go to event page')}
        </ButtonLink>
      </Card>
    </div>
  );
}
