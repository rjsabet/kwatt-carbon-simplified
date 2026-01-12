import React, { useState, useEffect } from 'react';
import { AlertCircle, Eye, EyeOff, ArrowRight, Loader, Mail, CheckCircle } from 'lucide-react';
import { useAuth } from '../components/AuthProvider';
import { useNavigate } from 'react-router-dom';
import { Modal } from '../components/Modal';
import { supabase } from '../lib/supabase';
import { Turnstile } from '@marsidev/react-turnstile';

// Carousel slides - replace placeholder images with your actual screenshots
const CAROUSEL_SLIDES = [
    {
        image: 'public/carbon-flappy-demo.gif', // Replace with: '/images/preview-1.jpg'
        tagline: 'Build faster with AI',
        subtitle: 'Create beautiful applications in minutes'
    },
    /*
    {
        image: null, // Replace with: '/images/preview-2.jpg'
        tagline: 'Design without limits',
        subtitle: 'Bring your ideas to life effortlessly'
    },
    */
    /*
    {
        image: null, // Replace with: '/images/preview-3.jpg'
        tagline: 'Deploy with confidence',
        subtitle: 'Ship your web app generations through us or externally'
    }
    */
];

const CAROUSEL_INTERVAL = 5000; // 5 seconds per slide

export function Auth() {
    const [isLogin, setIsLogin] = useState(true);
    const [authStep, setAuthStep] = useState('credentials'); // 'credentials' | 'plan_selection'
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [agreedToTerms, setAgreedToTerms] = useState(false);

    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [currentSlide, setCurrentSlide] = useState(0);
    const [showTermsModal, setShowTermsModal] = useState(false);
    const [showPrivacyModal, setShowPrivacyModal] = useState(false);

    // Bot protection
    const [honeypot, setHoneypot] = useState('');
    const [turnstileToken, setTurnstileToken] = useState('');

    const { signIn, signUp } = useAuth();
    const navigate = useNavigate();

    // Auto-rotate carousel
    useEffect(() => {
        const timer = setInterval(() => {
            setCurrentSlide((prev) => (prev + 1) % CAROUSEL_SLIDES.length);
        }, CAROUSEL_INTERVAL);

        // Check for verification or reset flags in URL
        const params = new URLSearchParams(window.location.search);
        if (params.get('verified') === 'true') {
            setAuthStep('verification_success');
        } else if (params.get('reset') === 'true') {
            // Existing reset logic if needed, or just let them login
            // For now, verification success is the priority
        }

        return () => clearInterval(timer);
    }, []);

    const handleCredentialsSubmit = async (e) => {
        e.preventDefault();
        setError('');

        if (isLogin) {
            // Sign in flow
            setLoading(true);
            try {
                const { error } = await signIn(email, password);
                if (error) throw error;
                // Preserve query params (e.g., checkout=success)
                navigate('/' + window.location.search);
            } catch (err) {
                setError(err.message);
            } finally {
                setLoading(false);
            }
        } else {
            // Sign up flow - validate first
            if (!agreedToTerms) {
                setError('Please agree to the Terms & Conditions to continue.');
                return;
            }

            // Honeypot check - silently fail if bot fills hidden field
            if (honeypot) {
                setError('Unable to create account. Please try again.');
                return;
            }

            // Turnstile validation - require token only if Turnstile is configured
            if (import.meta.env.VITE_TURNSTILE_SITE_KEY && !turnstileToken) {
                setError('Please complete the security check.');
                return;
            }

            setLoading(true);
            try {
                const { data, error } = await signUp(email, password, {
                    ...(turnstileToken && { captchaToken: turnstileToken }),
                    data: {
                        display_name: `${firstName} ${lastName}`.trim()
                    },
                    emailRedirectTo: `${window.location.origin}/auth?verified=true`
                });
                if (error) throw error;

                // Skip email verification - go directly to dashboard
                navigate('/' + window.location.search);
            } catch (err) {
                setError(err.message);
            } finally {
                setLoading(false);
            }
        }
    };

    const handleForgotPassword = async () => {
        if (!email) {
            setError('Please enter your email address first.');
            return;
        }

        setLoading(true);
        try {
            const { error } = await supabase.auth.resetPasswordForEmail(email, {
                redirectTo: `${window.location.origin}/auth?reset=true`
            });
            if (error) throw error;
            setError('Check your email for the password reset link.');
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const toggleMode = () => {
        setIsLogin(!isLogin);
        setError('');
        setAuthStep('credentials');
        setAgreedToTerms(false);
    };

    return (
        <div className="auth-container">
            {/* Left Panel - Full Background Image Carousel */}
            <div className="auth-left-panel">
                {/* Carousel Slides */}
                {CAROUSEL_SLIDES.map((slide, index) => (
                    <div
                        key={index}
                        className={`auth-slide ${index === currentSlide ? 'active' : ''}`}
                    >
                        {slide.image ? (
                            <img src={slide.image} alt={slide.tagline} className="auth-slide-image" />
                        ) : (
                            <div className="auth-slide-placeholder">
                                <span>[Preview {index + 1}]</span>
                            </div>
                        )}
                    </div>
                ))}

                {/* Gradient overlay */}
                <div className="auth-gradient-overlay" />

                {/* Logo - Top Left */}
                <div className="auth-logo auth-logo-left">
                    <img
                        src="/carbon-mvp-logo.png"
                        alt="Carbon Logo"
                        style={{ width: '32px', height: 'auto' }}
                    />
                    <span>Carbon</span>
                </div>

                {/* Tagline - Bottom (dynamic based on current slide) */}
                <div className="auth-tagline">
                    <h2>{CAROUSEL_SLIDES[currentSlide].tagline}</h2>
                    <p>{CAROUSEL_SLIDES[currentSlide].subtitle}</p>
                </div>

                {/* Carousel Indicators */}
                <div className="auth-carousel-indicators">
                    {CAROUSEL_SLIDES.map((_, index) => (
                        <button
                            key={index}
                            className={`auth-indicator ${index === currentSlide ? 'active' : ''}`}
                            onClick={() => setCurrentSlide(index)}
                            aria-label={`Go to slide ${index + 1}`}
                        />
                    ))}
                </div>
            </div>

            {/* Right Panel - Auth Form */}
            <div className="auth-right-panel">
                {/* Header with logo (mobile) and toggle */}
                <div className="auth-header">
                    {/* Logo for mobile - centered */}
                    <div className="auth-logo auth-logo-mobile">
                        <img
                            src="/carbon-mvp-logo.png"
                            alt="Carbon Logo"
                            style={{ width: '32px', height: 'auto' }}
                        />
                        <span>Carbon</span>
                    </div>

                    {/* Toggle Button */}
                    <button onClick={toggleMode} className="auth-toggle-btn">
                        {isLogin ? 'Create an account' : 'Sign in'}
                    </button>
                </div>

                {/* Form Content */}
                <div className="auth-form-container">
                    {authStep === 'credentials' && (
                        <>
                            <h1 className="auth-title">
                                {isLogin ? 'Log in' : 'Create an account'}
                            </h1>

                            {!isLogin && (
                                <p className="auth-subtitle">
                                    Get started for free or select one of our generous plans for higher limits and more features.
                                </p>
                            )}

                            {/* Error Message */}
                            {error && (
                                <div className="auth-error">
                                    <AlertCircle size={16} />
                                    {error}
                                </div>
                            )}

                            <form onSubmit={handleCredentialsSubmit} className="auth-form">
                                {/* Name Fields (Signup only) */}
                                {!isLogin && (
                                    <div className="auth-name-row">
                                        <div>
                                            <label className="auth-label">First name</label>
                                            <input
                                                type="text"
                                                className="input"
                                                placeholder="John"
                                                value={firstName}
                                                onChange={(e) => setFirstName(e.target.value)}
                                            />
                                        </div>
                                        <div>
                                            <label className="auth-label">Last name</label>
                                            <input
                                                type="text"
                                                className="input"
                                                placeholder="Doe"
                                                value={lastName}
                                                onChange={(e) => setLastName(e.target.value)}
                                            />
                                        </div>
                                    </div>
                                )}

                                {/* Email */}
                                <div>
                                    <label className="auth-label">Email</label>
                                    <input
                                        type="email"
                                        className="input"
                                        placeholder="you@example.com"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        required
                                    />
                                </div>

                                {/* Password */}
                                <div>
                                    <label className="auth-label">Password</label>
                                    <div className="auth-password-wrapper">
                                        <input
                                            type={showPassword ? 'text' : 'password'}
                                            className="input"
                                            placeholder="Enter your password"
                                            value={password}
                                            onChange={(e) => setPassword(e.target.value)}
                                            required
                                            style={{ paddingRight: '2.5rem' }}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword(!showPassword)}
                                            className="auth-password-toggle"
                                        >
                                            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                                        </button>
                                    </div>
                                </div>

                                {/* Forgot Password (Sign-in only) */}
                                {isLogin && (
                                    <div style={{ textAlign: 'right', marginTop: '-0.5rem' }}>
                                        <button
                                            type="button"
                                            onClick={handleForgotPassword}
                                            className="auth-forgot-link"
                                        >
                                            Forgot password?
                                        </button>
                                    </div>
                                )}

                                {/* Terms & Conditions (Signup only) */}
                                {!isLogin && (
                                    <div className="auth-terms">
                                        <input
                                            type="checkbox"
                                            id="terms"
                                            checked={agreedToTerms}
                                            onChange={(e) => setAgreedToTerms(e.target.checked)}
                                            className="auth-checkbox"
                                        />
                                        <label htmlFor="terms" className="auth-terms-label">
                                            I agree to the <button type="button" onClick={() => setShowTermsModal(true)} className="auth-link-btn">Terms & Conditions</button> and <button type="button" onClick={() => setShowPrivacyModal(true)} className="auth-link-btn">Privacy Policy</button>
                                        </label>
                                    </div>
                                )}

                                {/* Honeypot field - hidden from humans, bots will fill it */}
                                <input
                                    type="text"
                                    name="website"
                                    value={honeypot}
                                    onChange={(e) => setHoneypot(e.target.value)}
                                    style={{ position: 'absolute', left: '-9999px', opacity: 0 }}
                                    tabIndex={-1}
                                    autoComplete="off"
                                    aria-hidden="true"
                                />

                                {/* Cloudflare Turnstile (Signup only) */}
                                {!isLogin && import.meta.env.VITE_TURNSTILE_SITE_KEY && (
                                    <div className="auth-turnstile">
                                        <Turnstile
                                            siteKey={import.meta.env.VITE_TURNSTILE_SITE_KEY}
                                            onSuccess={(token) => setTurnstileToken(token)}
                                            onError={() => setTurnstileToken('')}
                                            onExpire={() => setTurnstileToken('')}
                                        />
                                    </div>
                                )}

                                {/* Submit Button */}
                                <button
                                    type="submit"
                                    className="btn btn-primary auth-submit-btn"
                                    disabled={loading}
                                >
                                    {loading ? (
                                        <Loader size={18} style={{ animation: 'spin 1s linear infinite' }} />
                                    ) : (
                                        <>
                                            {isLogin ? 'Sign in' : 'Continue'}
                                            {!isLogin && <ArrowRight size={18} />}
                                        </>
                                    )}
                                </button>
                            </form>
                        </>
                    )}

                    {/* Terms Modal */}
                    <Modal
                        isOpen={showTermsModal}
                        onClose={() => setShowTermsModal(false)}
                        title="Terms & Conditions"
                        footer={
                            <button
                                onClick={() => {
                                    setAgreedToTerms(true);
                                    setShowTermsModal(false);
                                }}
                                className="btn btn-primary"
                            >
                                I Agree
                            </button>
                        }
                    >
                        <div className="legal-content">
                            <h3>1. Introduction</h3>
                            <p>Welcome to Carbon, a service provided by Kilowatt Engineering and Design, Inc. By accessing or using our platform, you agree to be bound by these Terms & Conditions.</p>

                            <h3>2. Service Description</h3>
                            <p>Carbon is an AI-powered development platform that allows users to generate, edit, and deploy web applications. Features include code generation, project management, and hosting capabilities.</p>

                            <h3>3. User Accounts</h3>
                            <p>To use Carbon, you must create an account. You are responsible for maintaining the confidentiality of your account credentials and for all activities that occur under your account.</p>

                            <h3>4. Intellectual Property</h3>
                            <p><strong>Your Content:</strong> You retain ownership of the code and applications you generate using Carbon ("User Generative Content"). Kilowatt Engineering and Design, Inc. claims no ownership over your specific project outputs if you are a paid plan user.</p>
                            <p><strong>Our Platform:</strong> Kilowatt Engineering and Design, Inc. retains all rights, title, and interest in and to the Carbon platform, including its underlying software, AI models, and interface.</p>

                            <h3>5. Subscription Plans</h3>
                            <p>Carbon offers Free (Preview), Basic, and Pro plans. Subscription fees are billed monthly. Paid plans unlock additional features such as higher generation limits, project downloads, and custom domain deployment.</p>

                            <h3>6. Acceptable Use Policy</h3>
                            <p>You agree not to use Carbon to generate or deploy applications that are illegal, harmful, or violate the rights of others. We reserve the right to suspend or terminate accounts that violate this policy.</p>

                            <h3>7. Limitation of Liability</h3>
                            <p>Carbon is provided "as is" without warranties of any kind. Kilowatt Engineering and Design, Inc. shall not be liable for any indirect, incidental, or consequential damages arising from your use of the service.</p>
                        </div>
                    </Modal>

                    {/* Privacy Modal */}
                    <Modal
                        isOpen={showPrivacyModal}
                        onClose={() => setShowPrivacyModal(false)}
                        title="Privacy Policy"
                    >
                        <div className="legal-content">
                            <h3>1. Information We Collect</h3>
                            <p>Kilowatt Engineering and Design, Inc. collects information you provide directly to us, such as your name, email address, and payment information when you register for Carbon.</p>
                            <p>We also collect usage data, including the prompts you enter and the code generated, to provide and improve our service.</p>

                            <h3>2. How We Use Your Information</h3>
                            <p>We use your information to:</p>
                            <ul>
                                <li>Provide, maintain, and improve the Carbon platform.</li>
                                <li>Process your transactions and manage your subscription.</li>
                                <li>Send you technical notices, updates, and support messages.</li>
                                <li>Process AI generations via third-party LLM and SLM providers (data sent is limited to prompts and context).</li>
                            </ul>

                            <h3>3. Data Security</h3>
                            <p>We implement reasonable security measures to protect your personal information. However, no method of transmission over the Internet is 100% secure.</p>

                            <h3>4. Cookies</h3>
                            <p>We use cookies to maintain your authenticated session and preference settings. By using Carbon, you consent to our use of cookies.</p>

                            <h3>5. Contact Us</h3>
                            <p>If you have questions about this Privacy Policy, please contact Kilowatt Engineering and Design, Inc at https://kwatt.dev.</p>
                        </div>
                    </Modal>



                </div>
            </div>

            {authStep === 'verification_pending' && (
                <div style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 50,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'var(--bg-secondary)'
                }}>
                    <div className="auth-form-container" style={{ maxWidth: '480px' }}>
                        <div style={{ textAlign: 'center' }}>
                            <div style={{
                                width: '64px',
                                height: '64px',
                                background: 'rgba(119, 123, 214, 0.1)',
                                borderRadius: '50%',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                margin: '0 auto 1.5rem auto'
                            }}>
                                <Mail size={32} color="var(--accent-primary)" />
                            </div>
                            <h1 className="auth-title">Verify your email</h1>
                            <p className="auth-subtitle">
                                We've sent a verification link to <strong>{email}</strong>.
                                <br />
                                Please check your inbox to continue.
                            </p>

                            <div style={{
                                background: 'rgba(255, 171, 0, 0.1)', // Amber/Warning tint
                                border: '1px solid rgba(255, 171, 0, 0.3)',
                                padding: '1rem',
                                borderRadius: '0.5rem',
                                marginBottom: '2rem',
                                fontSize: '0.875rem',
                                color: 'var(--text-primary)'
                            }}>
                                <strong>Don't see it?</strong> Check your <span style={{ textDecoration: 'underline' }}>spam folder</span>.
                            </div>

                            <button
                                onClick={() => {
                                    setAuthStep('credentials');
                                    setIsLogin(true);
                                }}
                                className="btn btn-primary btn-block"
                                style={{
                                    background: 'transparent',
                                    border: '1px solid var(--border-primary)',
                                    color: 'var(--text-primary)'
                                }}
                            >
                                Back to Sign In
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {authStep === 'verification_success' && (
                <div style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 50,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'var(--bg-secondary)'
                }}>
                    <div className="auth-form-container" style={{ maxWidth: '480px' }}>
                        <div style={{ textAlign: 'center' }}>
                            <div style={{
                                width: '64px',
                                height: '64px',
                                background: 'rgba(16, 185, 129, 0.1)', // Green tint
                                borderRadius: '50%',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                margin: '0 auto 1.5rem auto'
                            }}>
                                <CheckCircle size={32} color="#10B981" />
                            </div>
                            <h1 className="auth-title">Email Verified!</h1>
                            <p className="auth-subtitle">
                                Your email has been successfully verified. You can now sign in to start using Carbon.
                            </p>

                            <button
                                onClick={() => {
                                    setAuthStep('credentials');
                                    setIsLogin(true);
                                    setError('');
                                }}
                                className="btn btn-primary auth-submit-btn"
                            >
                                Sign in
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Styles */}
            <style>{`
                @keyframes spin {
                    to { transform: rotate(360deg); }
                }

                .auth-container {
                    height: 100vh;
                    display: flex;
                    background: var(--bg-secondary);
                    position: relative;
                }

                /* Left Panel - Background */
                .auth-left-panel {
                    flex: 1;
                    position: relative;
                    overflow: hidden;
                    display: flex;
                    flex-direction: column;
                }

                /* Carousel Slides */
                .auth-slide {
                    position: absolute;
                    inset: 0;
                    opacity: 0;
                    transition: opacity 0.8s ease-in-out;
                }

                .auth-slide.active {
                    opacity: 1;
                }

                .auth-slide-image {
                    width: 100%;
                    height: 100%;
                    object-fit: contain;
                }

                .auth-slide-placeholder {
                    width: 100%;
                    height: 100%;
                    background: linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%);
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    color: var(--text-muted);
                    font-size: 0.875rem;
                }

                /* Carousel Indicators */
                .auth-carousel-indicators {
                    position: absolute;
                    bottom: 1.5rem;
                    left: 50%;
                    transform: translateX(-50%);
                    display: flex;
                    gap: 0.5rem;
                    z-index: 15;
                }

                .auth-indicator {
                    width: 8px;
                    height: 8px;
                    border-radius: 50%;
                    border: none;
                    background: rgba(255, 255, 255, 0.3);
                    cursor: pointer;
                    padding: 0;
                    transition: all 0.3s ease;
                }

                .auth-indicator:hover {
                    background: rgba(255, 255, 255, 0.5);
                }

                .auth-indicator.active {
                    background: var(--accent-primary);
                    width: 24px;
                    border-radius: 4px;
                }

                .auth-gradient-overlay {
                    position: absolute;
                    inset: 0;
                    background: linear-gradient(to bottom, rgba(0,0,0,0.3) 0%, transparent 30%, transparent 70%, rgba(0,0,0,0.5) 100%);
                    pointer-events: none;
                }

                /* Logo */
                .auth-logo {
                    display: flex;
                    align-items: center;
                    gap: 0.75rem;
                    z-index: 10;
                }

                .auth-logo span {
                    font-size: 1.25rem;
                    font-weight: 700;
                    font-family: 'Chillax-Variable', sans-serif;
                    color: var(--text-primary);
                }

                .auth-logo-left {
                    position: absolute;
                    top: 1.5rem;
                    left: 1.5rem;
                }

                .auth-logo-mobile {
                    display: none;
                }

                /* Tagline */
                .auth-tagline {
                    position: absolute;
                    bottom: 4rem;
                    left: 1.5rem;
                    right: 1.5rem;
                    z-index: 10;
                }

                .auth-tagline h2 {
                    font-size: 1.5rem;
                    font-weight: 300;
                    color: var(--text-primary);
                    margin-bottom: 0.5rem;
                    transition: opacity 0.5s ease;
                }

                .auth-tagline p {
                    color: var(--text-secondary);
                    font-size: 0.875rem;
                    transition: opacity 0.5s ease;
                }

                /* Right Panel */
                .auth-right-panel {
                    flex: 1;
                    display: flex;
                    flex-direction: column;
                    background: var(--bg-primary);
                    z-index: 20;
                }

                .auth-header {
                    display: flex;
                    justify-content: flex-end;
                    align-items: center;
                    padding: 1.5rem 2rem;
                    border-bottom: 1px solid var(--border-primary);
                }

                .auth-toggle-btn {
                    background: transparent;
                    border: 1px solid var(--border-primary);
                    color: var(--text-primary);
                    padding: 0.5rem 1rem;
                    font-size: 0.875rem;
                    cursor: pointer;
                    transition: all 0.2s;
                }

                .auth-toggle-btn:hover {
                    border-color: var(--accent-primary);
                    color: var(--accent-primary);
                }

                .auth-form-container {
                    flex: 1;
                    display: flex;
                    flex-direction: column;
                    justify-content: center;
                    padding: 2rem 3rem;
                    max-width: 480px;
                    margin: 0 auto;
                    width: 100%;
                }

                .auth-title {
                    font-size: 1.75rem;
                    font-weight: 600;
                    color: var(--text-primary);
                    margin-bottom: 1.5rem;
                }

                .auth-subtitle {
                    color: var(--text-secondary);
                    margin-bottom: 2rem;
                    font-size: 0.875rem;
                }

                .auth-error {
                    margin-bottom: 1.5rem;
                    padding: 0.75rem;
                    border: 1px solid #ff4444;
                    color: #ff4444;
                    font-size: 0.75rem;
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                }

                .auth-form {
                    display: flex;
                    flex-direction: column;
                    gap: 1rem;
                }

                .auth-name-row {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 1rem;
                }

                .auth-label {
                    display: block;
                    margin-bottom: 0.5rem;
                    font-size: 0.75rem;
                    text-transform: uppercase;
                    color: var(--text-secondary);
                    letter-spacing: 0.05em;
                }

                .auth-password-wrapper {
                    position: relative;
                }

                .auth-password-toggle {
                    position: absolute;
                    right: 0.75rem;
                    top: 50%;
                    transform: translateY(-50%);
                    background: none;
                    border: none;
                    color: var(--text-muted);
                    cursor: pointer;
                    padding: 0.25rem;
                }

                .auth-forgot-link {
                    background: none;
                    border: none;
                    color: var(--accent-primary);
                    font-size: 0.875rem;
                    cursor: pointer;
                    text-decoration: underline;
                }

                .auth-forgot-link:hover {
                    color: var(--text-primary);
                }

                .auth-terms {
                    display: flex;
                    align-items: flex-start;
                    gap: 0.75rem;
                    margin-top: 0.5rem;
                }

                .auth-checkbox {
                    width: 18px;
                    height: 18px;
                    margin-top: 2px;
                    accent-color: var(--accent-primary);
                    cursor: pointer;
                }

                .auth-terms-label {
                    font-size: 0.875rem;
                    color: var(--text-secondary);
                    cursor: pointer;
                    line-height: 1.4;
                }

                .auth-terms-label a {
                    color: var(--accent-primary);
                    text-decoration: underline;
                }

                .auth-submit-btn {
                    margin-top: 1rem;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 0.5rem;
                }

                .auth-turnstile {
                    display: flex;
                    justify-content: center;
                    margin-top: 0.5rem;
                }

                .auth-back-link {
                    margin-top: 1rem;
                    background: none;
                    border: none;
                    color: var(--text-secondary);
                    font-size: 0.875rem;
                    cursor: pointer;
                    text-decoration: underline;
                }

                /* Mobile Responsive */
                @media (max-width: 768px) {
                    .auth-container {
                        flex-direction: column;
                    }

                    .auth-left-panel {
                        position: absolute;
                        inset: 0;
                        z-index: 1;
                    }

                    .auth-logo-left {
                        display: none;
                    }

                    .auth-tagline {
                        display: none;
                    }

                    .auth-carousel-indicators {
                        display: none;
                    }

                    .auth-right-panel {
                        position: relative;
                        z-index: 10;
                        background: rgba(45, 45, 45, 0.95);
                        backdrop-filter: blur(10px);
                        min-height: 100vh;
                    }

                    .auth-header {
                        justify-content: space-between;
                    }

                    .auth-logo-mobile {
                        display: flex;
                    }

                    .auth-form-container {
                        padding: 1.5rem;
                    }

                    .auth-name-row {
                        grid-template-columns: 1fr;
                    }
                }

            .auth-link-btn {
                background: none;
                border: none;
                color: var(--accent-primary);
                text-decoration: underline;
                cursor: pointer;
                padding: 0;
                font-family: inherit;
                font-size: inherit;
            }

            .legal-content h3 {
                font-size: 1.1rem;
                font-weight: 600;
                color: var(--text-primary);
                margin-top: 1.5rem;
                margin-bottom: 0.5rem;
            }

            .legal-content h3:first-child {
                margin-top: 0;
            }

            .legal-content p {
                margin-bottom: 1rem;
                color: var(--text-secondary);
            }

            .legal-content ul {
                margin-bottom: 1rem;
                padding-left: 1.5rem;
                color: var(--text-secondary);
            }

            .legal-content li {
                margin-bottom: 0.25rem;
            }
        `}</style>
        </div >
    );
}
