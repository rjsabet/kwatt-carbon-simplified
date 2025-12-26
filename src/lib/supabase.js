
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://placeholder.supabase.co'
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'placeholder'

if (!import.meta.env.VITE_SUPABASE_URL) {
    console.warn('Supabase URL is missing! Using placeholder. Make sure VITE_SUPABASE_URL is set in .env');
}


export const supabase = createClient(supabaseUrl, supabaseAnonKey)
