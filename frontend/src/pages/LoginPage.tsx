import { useState } from 'react';
import { api } from '@/lib/api';
import { Terminal } from 'lucide-react';

export function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await api.login(username, password);
      if (res.success || res.authenticated) {
        window.location.href = '/cluster';
      } else {
        setError(res.error || 'Invalid credentials');
      }
    } catch {
      setError('Login failed');
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-8">
          <div className="w-12 h-12 bg-gradient-to-br from-accent to-kyma-violet rounded-xl flex items-center justify-center shadow-[0_0_20px_rgba(99,102,241,0.4)] mb-4">
            <Terminal className="h-5 w-5 text-white" />
          </div>
          <h1 className="text-xl font-bold text-kyma-text">BTP Kyma Manager</h1>
          <p className="text-sm text-kyma-muted mt-1">Sign in to continue</p>
        </div>

        <form onSubmit={handleLogin} className="bg-card border border-white/[0.06] rounded-xl p-6 space-y-4">
          {error && (
            <div className="bg-kyma-red/10 border border-kyma-red/25 rounded-lg p-3 text-sm text-kyma-red">{error}</div>
          )}
          <div>
            <label className="block text-xs font-medium text-kyma-muted mb-1.5">Username</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full h-9 px-3 rounded-md border border-white/[0.08] bg-black/30 text-kyma-text text-sm focus:outline-none focus:border-accent/50"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-kyma-muted mb-1.5">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-9 px-3 rounded-md border border-white/[0.08] bg-black/30 text-kyma-text text-sm focus:outline-none focus:border-accent/50"
              required
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full h-9 bg-accent hover:bg-accent-hover text-white rounded-md text-sm font-medium transition-colors disabled:opacity-50"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
