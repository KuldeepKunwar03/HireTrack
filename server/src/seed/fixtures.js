// Demo data. All people are fictional. Every demo account uses the password below.
export const DEMO_PASSWORD = 'password123';

export const users = [
  { key: 'admin', name: 'Asha Admin', email: 'admin@hiretrack.dev', role: 'admin' },
  { key: 'riya', name: 'Riya Recruiter', email: 'riya@hiretrack.dev', role: 'recruiter' },
  { key: 'arjun', name: 'Arjun Recruiter', email: 'arjun@hiretrack.dev', role: 'recruiter' },
  { key: 'viewer', name: 'Vikram Viewer', email: 'viewer@hiretrack.dev', role: 'viewer' },
];

export const jobs = [
  { key: 'fe', title: 'Frontend Engineer', department: 'Engineering', location: 'Bengaluru', owner: 'riya' },
  { key: 'design', title: 'Product Designer', department: 'Design', location: 'Remote', owner: 'riya' },
  { key: 'be', title: 'Backend Engineer', department: 'Engineering', location: 'Pune', owner: 'arjun' },
  { key: 'data', title: 'Data Analyst', department: 'Analytics', location: 'Hyderabad', owner: 'arjun' },
];

// noticePeriodDays drives availableFrom (today + notice), which answers "who can join soon?".
export const candidates = [
  { name: 'Priya Sharma', email: 'priya.sharma@example.com', job: 'fe', stage: 'interview', noticePeriodDays: 30, experienceYears: 4, expectedSalary: 1800000, currentCompany: 'Flipkart', location: 'Bengaluru', skills: ['React', 'TypeScript', 'CSS'], source: 'LinkedIn' },
  { name: 'Ananya Iyer', email: 'ananya.iyer@example.com', job: 'fe', stage: 'offer', noticePeriodDays: 0, experienceYears: 3, expectedSalary: 1500000, currentCompany: 'Freelance', location: 'Chennai', skills: ['React', 'Next.js'], source: 'Referral' },
  { name: 'Neha Kapoor', email: 'neha.kapoor@example.com', job: 'fe', stage: 'rejected', noticePeriodDays: 60, experienceYears: 2, expectedSalary: 1200000, currentCompany: 'Infosys', location: 'Pune', skills: ['Angular', 'JavaScript'], source: 'Naukri' },
  { name: 'Rohan Das', email: 'rohan.das@example.com', job: 'fe', stage: 'screening', noticePeriodDays: 90, experienceYears: 6, expectedSalary: 2600000, currentCompany: 'Swiggy', location: 'Bengaluru', skills: ['React', 'GraphQL', 'Node.js'], source: 'LinkedIn' },
  { name: 'Sneha Reddy', email: 'sneha.reddy@example.com', job: 'design', stage: 'applied', noticePeriodDays: 60, experienceYears: 5, expectedSalary: 2000000, currentCompany: 'Zoho', location: 'Hyderabad', skills: ['Figma', 'User Research'], source: 'Dribbble' },
  { name: 'Vivek Joshi', email: 'vivek.joshi@example.com', job: 'design', stage: 'interview', noticePeriodDays: 15, experienceYears: 3, expectedSalary: 1400000, currentCompany: 'Cred', location: 'Remote', skills: ['Figma', 'Prototyping'], source: 'Referral' },
  { name: 'Rahul Verma', email: 'rahul.verma@example.com', job: 'be', stage: 'screening', noticePeriodDays: 90, experienceYears: 7, expectedSalary: 3000000, currentCompany: 'Paytm', location: 'Noida', skills: ['Node.js', 'MongoDB', 'AWS'], source: 'LinkedIn' },
  { name: 'Mohammed Faiz', email: 'mohammed.faiz@example.com', job: 'be', stage: 'interview', noticePeriodDays: 0, experienceYears: 4, expectedSalary: 2200000, currentCompany: 'Between jobs', location: 'Pune', skills: ['Go', 'PostgreSQL', 'Docker'], source: 'Naukri' },
  { name: 'Aditya Singh', email: 'aditya.singh@example.com', job: 'be', stage: 'hired', noticePeriodDays: 30, experienceYears: 5, expectedSalary: 2400000, currentCompany: 'TCS', location: 'Pune', skills: ['Java', 'Spring'], source: 'Referral' },
  { name: 'Lakshmi Menon', email: 'lakshmi.menon@example.com', job: 'be', stage: 'applied', noticePeriodDays: 45, experienceYears: 2, expectedSalary: 1300000, currentCompany: 'Wipro', location: 'Kochi', skills: ['Python', 'Django'], source: 'Careers page' },
  { name: 'Karan Mehta', email: 'karan.mehta@example.com', job: 'data', stage: 'interview', noticePeriodDays: 15, experienceYears: 3, expectedSalary: 1400000, currentCompany: 'Mu Sigma', location: 'Bengaluru', skills: ['SQL', 'Python', 'Tableau'], source: 'LinkedIn' },
  { name: 'Pooja Nair', email: 'pooja.nair@example.com', job: 'data', stage: 'screening', noticePeriodDays: 45, experienceYears: 1, expectedSalary: 900000, currentCompany: 'Deloitte', location: 'Hyderabad', skills: ['SQL', 'Excel', 'Power BI'], source: 'Campus' },
];
