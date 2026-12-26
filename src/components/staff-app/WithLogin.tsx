'use client'
import { supabase } from '@/lib/supabase'
import { bringLogin } from './login-client'

bringLogin(supabase)
export function WithLogin() { return null }
