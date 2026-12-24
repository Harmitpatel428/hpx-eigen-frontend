/** +919825010001 as people read it: +91 98250 10001. Other countries group their digits in their own ways, so those stay as they are. */
export const showPhone = (phone: string) => phone.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2');
