import type {APIRoute} from 'astro'
import {webClient} from '../../clients.ts'

export const GET: APIRoute = () => Response.json(webClient)
