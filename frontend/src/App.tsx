import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { WorkspacePage } from '@/pages/WorkspacePage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
})

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <WorkspacePage />
    </QueryClientProvider>
  )
}

export default App
