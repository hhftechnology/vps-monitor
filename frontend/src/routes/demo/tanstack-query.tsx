import { Card } from '@/design-system/components/Card'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

export const Route = createFileRoute('/demo/tanstack-query')({
  component: TanStackQueryDemo,
})

function TanStackQueryDemo() {
  const { data } = useQuery({
    queryKey: ['todos'],
    queryFn: () =>
      Promise.resolve([
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
        { id: 3, name: 'Charlie' },
      ]),
    initialData: [],
  })

  return (
    <main className="grid min-h-dvh place-items-center bg-surface-canvas p-4">
      <Card className="w-full max-w-2xl">
        <h1 className="text-xl font-semibold">TanStack Query Simple Promise Handling</h1>
        <ul className="divide-y divide-surface-border">
          {data.map((todo) => (
            <li key={todo.id} className="py-3">{todo.name}</li>
          ))}
        </ul>
      </Card>
    </main>
  )
}
