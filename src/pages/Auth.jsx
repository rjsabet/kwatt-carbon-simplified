import React, { useState } from 'react';
import { Terminal, ShieldCheck, AlertCircle } from 'lucide-react';
import { useAuth } from '../components/AuthProvider';
import { useNavigate } from 'react-router-dom';

export function Auth() {
    const [isLogin, setIsLogin] = useState(true);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const { signIn, signUp } = useAuth();
    const navigate = useNavigate();

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);

        try {
            const { error } = isLogin
                ? await signIn(email, password)
                : await signUp(email, password);

            if (error) throw error;

            if (!isLogin) {
                setError('Check your email for the verification link.');
            } else {
                navigate('/');
            }
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div style={{
            height: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'column',
            gap: '2rem'
        }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <img src="/carbon-mvp-logo.png" alt="Carbon Logo" style={{ width: '48px', height: 'auto' }} />
                <h1 style={{
                    fontSize: '2rem',
                    fontWeight: 700,
                    fontFamily: 'Chillax-Variable, sans-serif',
                    letterSpacing: '0.02em',
                    color: 'var(--text-primary)'
                }}>
                    Carbon
                </h1>
            </div>

            <div style={{
                width: '400px',
                border: '1px solid var(--border-primary)',
                padding: '2rem',
                background: 'var(--bg-secondary)'
            }}>
                <h2 style={{ marginBottom: '1.5rem', textTransform: 'uppercase', fontSize: '0.875rem', letterSpacing: '0.1em', color: 'var(--text-muted)' }}>
                    {isLogin ? 'System Access' : 'New Registration'}
                </h2>

                {error && (
                    <div style={{
                        marginBottom: '1rem',
                        padding: '0.75rem',
                        border: '1px solid #ff4444',
                        color: '#ff4444',
                        fontSize: '0.75rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem'
                    }}>
                        <AlertCircle size={16} />
                        {error}
                    </div>
                )}

                <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.75rem', textTransform: 'uppercase' }}>Email</label>
                        <input
                            type="email"
                            className="input"
                            placeholder="ACCESS_ID"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                        />
                    </div>
                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.75rem', textTransform: 'uppercase' }}>Password</label>
                        <input
                            type="password"
                            className="input"
                            placeholder="••••••••"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                        />
                    </div>
                    <button type="submit" className="btn btn-primary" style={{ marginTop: '1rem' }} disabled={loading}>
                        {loading ? 'Processing...' : (isLogin ? 'Authenticate' : 'Register')}
                    </button>
                </form>

                <div style={{ marginTop: '1.5rem', borderTop: '1px solid var(--border-primary)', paddingTop: '1rem', textAlign: 'center' }}>
                    <button
                        onClick={() => { setIsLogin(!isLogin); setError(''); }}
                        style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '0.75rem', cursor: 'pointer', textDecoration: 'underline' }}
                    >
                        {isLogin ? 'Initialize New Account' : 'Return to Login'}
                    </button>
                </div>
            </div>
        </div>
    );
}
