import { isAxiosError } from 'axios';
import { publicApi } from '../services/http';
import { refusal } from '../forms/refused';

/** One request of the pages before sign-in. Goes through the plain client, so nothing typed reaches the error reports. */
export async function send<T>(path: string, body?: object): Promise<T> {
  try {
    const url = `/api/v1/auth/${path}`;
    return (await (body ? publicApi.post<T>(url, body) : publicApi.get<T>(url))).data;
  } catch (error) {
    throw isAxiosError(error) ? refusal(error.response?.status, error.response?.data) : error;
  }
}
