import React, { useEffect, useState } from 'react';
import ProductCard from '../components/ProductCard';
import { supabase } from '../utils/supabaseClient';

const Home = () => {
    const [products, setProducts] = useState([
        // Dummy data for starter preview
        { id: 1, name: "Minimalist Leather Backpack", price: 120, description: "Handcrafted from premium Italian leather. Features a dedicated laptop compartment and ergonomic straps for daily comfort.", image_url: "https://placehold.co/600x400" },
        { id: 2, name: "Wireless Noise-Canceling Headphones", price: 250, description: "Immerse yourself in pure sound with active noise cancellation and 30-hour battery life. Designed for audiophiles.", image_url: "https://placehold.co/600x400" },
        { id: 3, name: "Smart Home Hub", price: 89, description: "Control your entire home with voice commands. Compatible with thousands of devices for seamless automation.", image_url: "https://placehold.co/600x400" },
        { id: 4, name: "Organic Cotton T-Shirt", price: 35, description: "Sustainably sourced and ultra-soft. The perfect staple for your capsule wardrobe.", image_url: "https://placehold.co/600x400" },
        { id: 5, name: "Ceramic Pour-Over Set", price: 45, description: "Brew coffee like a barista. Includes a ceramic dripper and glass carafe for the perfect bloom.", image_url: "https://placehold.co/600x400" },
        { id: 6, name: "Mechanical Keybord", price: 150, description: "Tactile feedback and customizable RGB lighting. Built for productivity and gaming enthusiasts.", image_url: "https://placehold.co/600x400" },
    ]);

    useEffect(() => {
        // Determine if we should fetch from Supabase
        // const fetchProducts = async () => {
        //   const { data, error } = await supabase.from('products').select('*');
        //   if (!error && data && data.length > 0) {
        //     setProducts(data);
        //   }
        // };
        // fetchProducts();
    }, []);

    return (
        <div className="container" style={{ padding: 'var(--space-8) 0' }}>
            <section style={{
                marginBottom: 'var(--space-8)',
                textAlign: 'center',
                padding: 'var(--space-12) 0',
                backgroundColor: 'var(--bg-secondary)',
                borderRadius: '24px'
            }}>
                <h1 style={{ marginBottom: 'var(--space-4)', color: 'var(--accent-primary)' }}>Curated Essentials</h1>
                <p className="text-secondary" style={{ maxWidth: '600px', margin: '0 auto', fontSize: '18px' }}>
                    Discover a collection of high-quality products designed to elevate your everyday life.
                    Simple, functional, and beautiful.
                </p>
            </section>

            <div className="grid grid-cols-3">
                {products.map(product => (
                    <ProductCard key={product.id} product={product} />
                ))}
            </div>
        </div>
    );
};

export default Home;
