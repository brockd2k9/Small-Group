import { SearchX } from 'lucide-react';
import { Button, EmptyState } from '../components/ui';
import { navigate } from '../app/router';

export function NotFound() {
  return (
    <EmptyState icon={SearchX} title="This page or record could not be found" action={<Button onClick={() => navigate('/dashboard')}>Go to the dashboard</Button>}>
      It may have been deleted, or the link may be out of date.
    </EmptyState>
  );
}
