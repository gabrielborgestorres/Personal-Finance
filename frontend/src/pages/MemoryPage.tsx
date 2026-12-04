import { Brain } from 'lucide-react';
import { useState } from 'react';
import { api, errorMessage, type MemoryOut } from '../api';
import { Card } from '../components/Card';
import { ErrorMessage } from '../components/ErrorMessage';
import { LoadingState } from '../components/LoadingState';
import { MemoryTable } from '../components/MemoryTable';
import { PageHeader } from '../components/PageHeader';
import { useAsync } from '../hooks/useAsync';
import { plural } from '../lib/format';

export function MemoryPage() {
  const memory = useAsync(() => api.listMemory(200), 'memory');
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function remove(entry: MemoryOut) {
    setErrors((prev) => {
      const next = { ...prev };
      delete next[String(entry.id)];
      return next;
    });
    try {
      await api.deleteMemory(entry.id);
      memory.setData((prev) => (prev ? prev.filter((m) => String(m.id) !== String(entry.id)) : prev));
    } catch (err) {
      setErrors((prev) => ({ ...prev, [String(entry.id)]: errorMessage(err) }));
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Memória de estabelecimentos"
        description="Classificações aprendidas com suas aprovações. Settl lembra o nome e categoria de cada estabelecimento; se uma linha é compartilhada é decidida por cartão, de como você arquivou esse estabelecimento no mesmo cartão. Remova uma entrada para fazer o classificador perguntar novamente."
      />
      <Card
        flush
        icon={Brain}
        title="Estabelecimentos memorizados"
        description={memory.data ? plural(memory.data.length, 'lançamento', 'lançamentos') : undefined}
        actions={memory.loading && <LoadingState inline />}
      >
        {memory.error && (
          <div className="p-5 sm:p-6">
            <ErrorMessage message={memory.error.message} onRetry={memory.reload} />
          </div>
        )}
        {!memory.data && !memory.error && (
          <div className="px-5 py-5 sm:px-6">
            <LoadingState rows={5} />
          </div>
        )}
        {memory.data && <MemoryTable entries={memory.data} errors={errors} onDelete={remove} />}
      </Card>
    </div>
  );
}
