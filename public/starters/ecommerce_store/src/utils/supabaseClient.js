
import { createClient } from '@supabase/supabase-js';

// TODO: Unleash the power of Supabase!
// 1. Create a new Supabase project
// 2. Get your URL and Anon Key from the API settings
// 3. Add them to a .env file (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)
// 4. Uncomment the lines below to start using your database

// const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
// const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// For now, exporting a dummy object to prevent errors if imported
export const supabase = {
    from: () => ({
        select: () => Promise.resolve({ data: [], error: null }),
        insert: () => Promise.resolve({ data: [], error: null }),
    })
};
