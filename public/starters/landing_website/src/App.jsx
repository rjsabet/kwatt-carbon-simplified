import React from 'react';
import { ArrowRight, CheckCircle, Smartphone, Globe, Layers } from 'lucide-react';

export default function App() {
    return (
        <div className="landing-page">
            {/* Navbar */}
            <nav className="navbar">
                <div className="container nav-container">
                    <div className="logo">BrandName</div>
                    <div className="nav-links">
                        <a href="#features">Features</a>
                        <a href="#testimonials">Testimonials</a>
                        <a href="#pricing">Pricing</a>
                    </div>
                    <button className="btn btn-primary">Get Started</button>
                </div>
            </nav>

            {/* Hero Section */}
            <header className="hero">
                <div className="container hero-content">
                    <h1 className="hero-title">Build faster with our platform</h1>
                    <p className="hero-subtitle">
                        The ultimate solution for scaling your business. Simple, powerful, and built for modern teams.
                    </p>
                    <div className="hero-actions">
                        <button className="btn btn-primary">Start Free Trial</button>
                        <button className="btn btn-secondary">
                            Learn More <ArrowRight size={16} />
                        </button>
                    </div>
                </div>
            </header>

            {/* Features Section */}
            <section id="features" className="section features">
                <div className="container">
                    <div className="section-header">
                        <h2>Everything you need</h2>
                        <p>Our platform comes packed with features to help you succeed.</p>
                    </div>

                    <div className="features-grid">
                        <div className="feature-card">
                            <div className="icon-box"><Globe size={24} /></div>
                            <h3>Global Reach</h3>
                            <p>Connect with customers around the world with our globally distributed infrastructure.</p>
                        </div>

                        <div className="feature-card">
                            <div className="icon-box"><Smartphone size={24} /></div>
                            <h3>Mobile First</h3>
                            <p>Designed to provide an exceptional experience on every device, from mobile to desktop.</p>
                        </div>

                        <div className="feature-card">
                            <div className="icon-box"><Layers size={24} /></div>
                            <h3>Seamless Integration</h3>
                            <p>Works perfectly with your favorite tools and services right out of the box.</p>
                        </div>
                    </div>
                </div>
            </section>

            {/* Footer */}
            <footer className="footer">
                <div className="container footer-content">
                    <div className="footer-col">
                        <div className="logo">BrandName</div>
                        <p className="footer-desc">
                            Making the world a better place through constructing elegant hierarchies.
                        </p>
                    </div>
                    <div className="footer-col">
                        <h4>Product</h4>
                        <a href="#">Features</a>
                        <a href="#">Pricing</a>
                        <a href="#">Documentation</a>
                    </div>
                    <div className="footer-col">
                        <h4>Company</h4>
                        <a href="#">About</a>
                        <a href="#">Blog</a>
                        <a href="#">Careers</a>
                    </div>
                    <div className="footer-col">
                        <h4>Legal</h4>
                        <a href="#">Privacy</a>
                        <a href="#">Terms</a>
                    </div>
                </div>
                <div className="container copyright">
                    &copy; {new Date().getFullYear()} BrandName. All rights reserved.
                </div>
            </footer>
        </div>
    );
}
