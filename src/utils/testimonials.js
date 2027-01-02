import { callApi } from './api.js';

/** Send what someone says about CAIP. Throws an error whose message can be shown to them. */
export const submitTestimonial = ({ stars, text, name, role, displayConsent }) => (
  callApi('/api/send-testimonial', { stars, text, name, role, displayConsent })
);
